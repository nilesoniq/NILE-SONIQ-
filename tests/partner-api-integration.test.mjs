import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker.js";

const schema = readFileSync(new URL("./fixtures/partner-integration-schema.sql", import.meta.url), "utf8");

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async first() { return this.database.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.database.prepare(this.sql).all(...this.params) }; }
  async run() {
    const result = this.database.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid || 0) } };
  }
}
class D1Database {
  constructor(database) { this.database = database; }
  prepare(sql) { return new D1Statement(this.database, sql); }
}

function makeEnvironment({ cleared = true } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(schema);
  const db = new D1Database(sqlite);
  const now = new Date();
  const past = new Date(now.getTime() - 60_000).toISOString();
  const songId = "song-staging-fixture";
  const artistId = "artist-staging-fixture";
  const partnerId = "partner-staging-fixture";
  const credentialId = "credential-staging-fixture";
  const token = "nsp_sandbox_testcredential0123456789abcdef0123456789abcdef";
  const audio = Buffer.from("NILESONIQ-STAGING-AUDIO-FIXTURE");
  const sha = value => createHash("sha256").update(value).digest("hex");

  sqlite.prepare("INSERT INTO artists(id,user_id,name) VALUES(?,?,?)").run(artistId,"user-staging-fixture","Staging Test Artist");
  sqlite.prepare("INSERT INTO songs(id,title,artist,audio_url,artist_id,approved,review_status,genre) VALUES(?,?,?,?,?,1,'approved','Test')").run(
    songId,"Staging Test Song","Staging Test Artist","https://staging.example/api/storage/audio/fixture.mp3",artistId
  );
  sqlite.prepare("INSERT INTO partner_accounts(id,legal_name,display_name,status) VALUES(?,?,?,'active')").run(
    partnerId,"Staging Test Partner Ltd","Staging Test Partner"
  );
  sqlite.prepare("INSERT INTO partner_agreements(id,partner_id,agreement_version,agreement_type,document_reference,document_hash,signed_at,effective_at,status,signed_by_partner,accepted_by_nilesoniq) VALUES(?,?,?,'master_partner',?,?,?,?,'executed',?,?)").run(
    "partner-agreement-fixture",partnerId,"test-v1","staging://executed-agreement","a".repeat(64),past,past,"Test Partner Signatory","NileSoniq Staging Test"
  );
  sqlite.prepare("INSERT INTO partner_catalogue_grants(id,partner_id,agreement_id,scope_type,song_id,use_type,territory,starts_at,status,approved_by,approved_at) VALUES(?,?,?,'song',?,'ai_playback','UG',?,'active','staging-test',?)").run(
    "partner-grant-fixture",partnerId,"partner-agreement-fixture",songId,past,past
  );
  sqlite.prepare("INSERT INTO partner_credentials(id,partner_id,credential_label,credential_hash,environment,scopes_json,status) VALUES(?,?,?,?,? ,?,'active')").run(
    credentialId,partnerId,"Integration test credential",sha(token),"sandbox",
    JSON.stringify(["rights:check","playback:authorize","usage:report"])
  );

  if (cleared) {
    const evidence = [
      ["evidence-master","master_ownership"],
      ["evidence-composition","composition_ownership"]
    ];
    for (const [id,type] of evidence) {
      sqlite.prepare("INSERT INTO rights_evidence(id,song_id,artist_id,evidence_type,submitted_by,verification_status,verified_by,verified_at) VALUES(?,?,?,?,?,'verified','staging-reviewer',datetime('now'))").run(
        id,songId,artistId,type,"staging-test"
      );
    }
    sqlite.prepare("INSERT INTO song_rights(id,song_id,rights_category,verification_status,evidence_id,verified_by,verified_at) VALUES(?,?,?,'verified',?,'staging-reviewer',datetime('now'))").run(
      "song-right-master",songId,"master","evidence-master"
    );
    sqlite.prepare("INSERT INTO song_rights(id,song_id,rights_category,verification_status,evidence_id,verified_by,verified_at) VALUES(?,?,?,'verified',?,'staging-reviewer',datetime('now'))").run(
      "song-right-composition",songId,"composition","evidence-composition"
    );
    sqlite.prepare("INSERT INTO song_rightsholders(id,song_right_id,holder_type,holder_artist_id,holder_name,ownership_percentage,verification_status,evidence_id) VALUES(?,?,'artist',?, ?,100,'verified',?)").run(
      "holder-master","song-right-master",artistId,"Staging Test Artist","evidence-master"
    );
    sqlite.prepare("INSERT INTO song_rightsholders(id,song_right_id,holder_type,holder_artist_id,holder_name,ownership_percentage,verification_status,evidence_id) VALUES(?,?,'songwriter',?, ?,100,'verified',?)").run(
      "holder-composition","song-right-composition",artistId,"Staging Test Songwriter","evidence-composition"
    );
    sqlite.prepare("INSERT INTO song_permissions(id,song_id,artist_id,permission_type,permission_status,master_rights_verified,composition_rights_verified,permission_version,consented_at,starts_at,territory) VALUES(?,?,?,'ai_playback','granted',1,1,'staging-v1',? ,?,'UG')").run(
      "permission-ai-playback",songId,artistId,now.toISOString(),past
    );
  }

  const media = {
    async head(key) {
      return key === "audio/fixture.mp3" ? { size: audio.length, httpMetadata: { contentType: "audio/mpeg" } } : null;
    },
    async get(key, options = {}) {
      if (key !== "audio/fixture.mp3") return null;
      const bytes = options.range ? audio.subarray(options.range.offset, options.range.offset + options.range.length) : audio;
      return { body: new Response(bytes).body };
    }
  };
  return {
    sqlite, db, token, songId, partnerId, audio,
    env: { DB: db, PARTNER_DB: db, MEDIA_BUCKET: media }
  };
}

async function call(env, path, { method = "GET", body, token, headers = {} } = {}) {
  const requestHeaders = new Headers(headers);
  if (token) requestHeaders.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) requestHeaders.set("Content-Type","application/json");
  const request = new Request("https://staging.example"+path,{
    method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body)
  });
  return worker.fetch(request,env,{waitUntil(){}});
}

test("real Worker handler completes rights check, protected R2 playback, and idempotent usage reporting", async () => {
  const fx = makeEnvironment();
  try {
    const rightsResponse = await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(rightsResponse.status,200);
    const rights = await rightsResponse.json();
    assert.equal(rights.eligible,true);
    assert.ok(rights.decision_id);

    const authResponse = await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-playback-0001",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth = await authResponse.json();
    assert.equal(auth.permission,"ai_playback");
    assert.ok(auth.playback_token.startsWith("nsp_play_"));
    assert.ok(Date.parse(auth.expires_at)>Date.now());
    assert.ok(Date.parse(auth.expires_at)<=Date.now()+310_000);

    const mediaResponse = await call(fx.env,new URL(auth.playback_url).pathname,{token:auth.playback_token});
    assert.equal(mediaResponse.status,200);
    assert.equal(mediaResponse.headers.get("cache-control"),"private, no-store");
    assert.deepEqual(Buffer.from(await mediaResponse.arrayBuffer()),fx.audio);

    const rangeResponse = await call(fx.env,new URL(auth.playback_url).pathname,{
      token:auth.playback_token,headers:{Range:"bytes=2-6"}
    });
    assert.equal(rangeResponse.status,206);
    assert.deepEqual(Buffer.from(await rangeResponse.arrayBuffer()),fx.audio.subarray(2,7));

    const occurred = new Date(Date.now()+500).toISOString();
    const report = {
      report_id:"staging-monthly-report-01",report_version:1,
      period_start:new Date(Date.now()-10_000).toISOString(),
      period_end:new Date(Date.now()+10_000).toISOString(),
      events:[{
        partner_event_id:"staging-event-0001",song_id:fx.songId,
        playback_session_id:auth.session_id,rights_decision_id:rights.decision_id,
        use_type:"ai_playback",event_type:"playback_completed",
        occurred_at:occurred,territory:"UG",quantity:1,duration_seconds:25
      }]
    };
    const headers={"Idempotency-Key":"staging-idempotency-0001"};
    const reportResponse = await call(fx.env,"/api/partner/v1/usage/report",{
      method:"POST",token:fx.token,body:report,headers
    });
    assert.equal(reportResponse.status,201);
    const accepted = await reportResponse.json();
    assert.equal(accepted.status,"accepted");
    assert.equal(accepted.events_received,1);
    assert.equal(accepted.royalty_calculation,"not_run");
    assert.equal(accepted.artist_credits,"not_created");

    const replayResponse = await call(fx.env,"/api/partner/v1/usage/report",{
      method:"POST",token:fx.token,body:report,headers
    });
    assert.equal(replayResponse.status,201);
    assert.equal((await replayResponse.json()).duplicate,true);

    const changedPayload = {...report,report_id:"different-report"};
    const conflictResponse = await call(fx.env,"/api/partner/v1/usage/report",{
      method:"POST",token:fx.token,body:changedPayload,headers
    });
    assert.equal(conflictResponse.status,409);

    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_usage_events").get().n,1);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_royalty_calculation_runs").get().n,0);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_royalty_allocations").get().n,0);
  } finally {
    fx.sqlite.close();
  }
});

test("partner API fails closed when song-level rights evidence is incomplete", async () => {
  const fx = makeEnvironment({cleared:false});
  try {
    const response = await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(response.status,200);
    const result = await response.json();
    assert.equal(result.eligible,false);
    assert.equal(result.decision_code,"SONG_PERMISSION_NOT_VERIFIED");
  } finally {
    fx.sqlite.close();
  }
});

test("protected media delivery rejects missing and incorrect playback tokens", async () => {
  const fx = makeEnvironment();
  try {
    const authResponse = await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-playback-0002",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();
    const missing=await call(fx.env,new URL(auth.playback_url).pathname);
    assert.equal(missing.status,401);
    const invalid=await call(fx.env,new URL(auth.playback_url).pathname,{token:"nsp_play_wrongtoken123456"});
    assert.equal(invalid.status,403);
  } finally {
    fx.sqlite.close();
  }
});

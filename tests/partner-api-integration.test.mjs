import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker.js";

const schema = readFileSync(new URL("./fixtures/partner-integration-schema.sql", import.meta.url), "utf8");
const aiRightsMigration = readFileSync(new URL("../migrations/20270101_partner_ai_rights_download_v2.sql", import.meta.url), "utf8");
const partnerFinanceMigration = readFileSync(new URL("../migrations/20270101_partner_finance_settlement_v3.sql", import.meta.url), "utf8");
const partnerFinanceWebhookMigration = readFileSync(new URL("../migrations/20270101_partner_finance_pesajet_webhook_v4.sql", import.meta.url), "utf8");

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
  constructor(database) { this.database = database; this.failAuditWrites = false; }
  prepare(sql) { return new D1Statement(this.database, sql); }
  async batch(statements) {
    this.database.exec("BEGIN");
    try {
      const results=[];
      for (const statement of statements) {
        if (this.failAuditWrites && statement.sql.includes("partner_api_audit_events")) {
          this.failAuditWrites=false;
          throw new Error("Injected audit storage failure");
        }
        const result=this.database.prepare(statement.sql).run(...statement.params);
        results.push({success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid||0)}});
      }
      this.database.exec("COMMIT");
      return results;
    } catch (e) {
      this.database.exec("ROLLBACK");
      throw e;
    }
  }
}

function makeEnvironment({ cleared = true } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(schema);
  sqlite.exec(aiRightsMigration);
  sqlite.exec(partnerFinanceMigration);
  sqlite.exec(partnerFinanceWebhookMigration);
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

  sqlite.prepare("INSERT INTO artists(id,user_id,name,earnings) VALUES(?,?,?,?)").run(artistId,"user-staging-fixture","Staging Test Artist",1234);
  sqlite.prepare("INSERT INTO songs(id,title,artist,audio_url,artist_id,approved,review_status,genre) VALUES(?,?,?,?,?,1,'approved','Test')").run(
    songId,"Staging Test Song","Staging Test Artist","https://staging.example/api/storage/audio/fixture.mp3",artistId
  );
  sqlite.prepare("UPDATE songs SET plays=17,downloads=9 WHERE id=?").run(songId);
  sqlite.prepare("INSERT INTO partner_accounts(id,legal_name,display_name,status) VALUES(?,?,?,'active')").run(
    partnerId,"Staging Test Partner Ltd","Staging Test Partner"
  );
  sqlite.prepare("INSERT INTO partner_agreements(id,partner_id,agreement_version,agreement_type,document_reference,document_hash,signed_at,effective_at,status,signed_by_partner,accepted_by_nilesoniq) VALUES(?,?,?,'master_partner',?,?,?,?,'executed',?,?)").run(
    "partner-agreement-fixture",partnerId,"test-v1","staging://executed-agreement","a".repeat(64),past,past,"Test Partner Signatory","NileSoniq Staging Test"
  );
  sqlite.prepare("INSERT INTO partner_commercial_schedules(id,partner_id,agreement_id,schedule_version,pricing_model,currency,effective_at,status,deduction_rules_json,rounding_rule,reporting_frequency,approved_by,approved_at) VALUES(?,?,?,?,'per_event','USD',?,'active','{}','minor_unit_half_up','monthly','staging-reviewer',datetime('now'))").run(
    "partner-schedule-fixture",partnerId,"partner-agreement-fixture","schedule-v1",past
  );
  sqlite.prepare("INSERT INTO partner_ai_download_rates(id,schedule_id,currency,price_amount_minor,rightsholder_pool_bps,nilesoniq_share_bps,price_version,effective_at,status,approved_by,approved_at) VALUES(?,?,'USD',100,8000,2000,'download-v1',?,'active','staging-reviewer',datetime('now'))").run(
    "partner-download-rate-fixture","partner-schedule-fixture",past
  );
  sqlite.prepare("INSERT INTO partner_ai_download_grants(id,partner_id,agreement_id,scope_type,song_id,territory,starts_at,status,approved_by,approved_at) VALUES(?,?,?,'song',?,'UG',?,'active','staging-reviewer',datetime('now'))").run(
    "partner-download-grant-fixture",partnerId,"partner-agreement-fixture",songId,past
  );
  sqlite.prepare("INSERT INTO partner_catalogue_grants(id,partner_id,agreement_id,scope_type,song_id,use_type,territory,starts_at,status,approved_by,approved_at) VALUES(?,?,?,'song',?,'ai_playback','UG',?,'active','staging-test',?)").run(
    "partner-grant-fixture",partnerId,"partner-agreement-fixture",songId,past,past
  );
  sqlite.prepare("INSERT INTO partner_credentials(id,partner_id,credential_label,credential_hash,environment,scopes_json,status) VALUES(?,?,?,?,? ,?,'active')").run(
    credentialId,partnerId,"Integration test credential",sha(token),"sandbox",
    JSON.stringify(["catalogue:search","rights:check","playback:authorize","download:authorize","usage:report"])
  );
  const adminUserId="93ed41b3-6165-4588-92ca-c4043af17cf8";
  const adminSession="staging-super-admin-session";
  sqlite.prepare("INSERT INTO auth_users(id,email) VALUES(?,?)").run(adminUserId,"nilesoniq@gmail.com");
  sqlite.prepare("INSERT INTO auth_sessions(token,user_id,expires_at) VALUES(?,?,?)").run(
    adminSession,adminUserId,new Date(now.getTime()+60*60*1000).toISOString()
  );
  sqlite.prepare("INSERT INTO admins(id,user_id,email,role,rank,active) VALUES(?,?,?,'super_admin','super_admin',1)").run(
    "staging-admin-record",adminUserId,"nilesoniq@gmail.com"
  );
  sqlite.prepare("INSERT INTO artist_wallets(artist_id,balance) VALUES(?,4321)").run(artistId);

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
    for(const [holderId,evidenceId] of [["holder-master","evidence-master"],["holder-composition","evidence-composition"]]){
      for(const useType of ["ai_playback","ai_download","ai_training"]){
        sqlite.prepare("INSERT INTO song_rightsholder_ai_consents(id,song_id,song_rightsholder_id,use_type,consent_status,territory,starts_at,evidence_id,submitted_by,reviewed_by,reviewed_at) VALUES(?,?,?,?,'granted','UG',?,?,?,'staging-reviewer',datetime('now'))").run(
          `consent-${holderId}-${useType}`,songId,holderId,useType,past,evidenceId,"staging-test"
        );
      }
    }
  }

  let failNextMediaGet=false;
  const media = {
    async head(key) {
      return key === "audio/fixture.mp3" ? { size: audio.length, httpMetadata: { contentType: "audio/mpeg" } } : null;
    },
    async get(key, options = {}) {
      if (failNextMediaGet) { failNextMediaGet=false; return null; }
      if (key !== "audio/fixture.mp3") return null;
      const bytes = options.range ? audio.subarray(options.range.offset, options.range.offset + options.range.length) : audio;
      return { body: new Response(bytes).body };
    }
  };
  return {
    sqlite, db, token, songId, partnerId, audio, adminSession,
    failNextMediaGet(){failNextMediaGet=true;},
    env: { DB: db, PARTNER_DB: db, MEDIA_BUCKET: media, PESAJET_WEBHOOK_SECRET: "staging-pesajet-webhook-secret" }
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

test("Founder AI rights-readiness report is read-only and fails closed before consent migration", async () => {
  const fx=makeEnvironment();
  try{
    const response=await call(fx.env,"/api/rights/admin/ai-readiness",{
      headers:{Cookie:`nile_session=${fx.adminSession}`}
    });
    assert.equal(response.status,200);
    const report=await response.json();
    assert.equal(report.success,true);
    assert.equal(report.summary.songs_reviewed,1);
    assert.equal(report.summary.master_verified,1);
    assert.equal(report.summary.composition_verified,1);
    assert.equal(report.summary.all_recorded_rightsholders_verified,1);
    assert.equal(report.summary.consent_schema_ready,true);
    assert.equal(report.summary.granted_rightsholder_consents.ai_playback,2);
    assert.equal(report.summary.granted_rightsholder_consents.ai_training,2);
    assert.equal(report.songs[0].ai_licensing_ready,false);
    assert.equal(report.songs[0].blocker,"PARTNER_GRANT_AND_COMMERCIAL_TERMS_REQUIRED");
    assert.match(report.notice,/Read-only/);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM songs").get().n,1);
  }finally{fx.sqlite.close();}
});

test("Founder can approve evidence-backed consent for a specific rightsholder and AI use", async () => {
  const fx=makeEnvironment();
  try{
    fx.sqlite.prepare("INSERT INTO song_rightsholder_ai_consents(id,song_id,song_rightsholder_id,use_type,consent_status,territory,starts_at,evidence_id,submitted_by) VALUES('pending-consent-fixture',?,'holder-master','ai_download','pending','KE',datetime('now'),'evidence-master','staging-submitter')").run(fx.songId);
    const response=await call(fx.env,"/api/rights/admin/ai-consents/pending-consent-fixture/review",{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`},body:{decision:"grant",review_note:"Signed consent evidence verified."}
    });
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.status,"granted");
    const row=fx.sqlite.prepare("SELECT consent_status,reviewed_by FROM song_rightsholder_ai_consents WHERE id='pending-consent-fixture'").get();
    assert.equal(row.consent_status,"granted");
    assert.equal(row.reviewed_by,"staging-admin-record");
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM song_ai_consent_events WHERE consent_id='pending-consent-fixture' AND event_type='granted'").get().n,1);
  }finally{fx.sqlite.close();}
});

test("partner rights check denies a song when one rightsholder lacks use-specific AI consent", async () => {
  const fx=makeEnvironment();
  try{
    fx.sqlite.prepare("DELETE FROM song_rightsholder_ai_consents WHERE song_rightsholder_id='holder-master' AND use_type='ai_playback'").run();
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.eligible,false);
    assert.equal(result.decision_code,"RIGHTSHOLDER_AI_CONSENT_MISSING");
  }finally{fx.sqlite.close();}
});

test("AI download authorisation delivers one protected MP3 and records the contracted price", async () => {
  const fx=makeEnvironment();
  try{
    const authResponse=await call(fx.env,"/api/partner/v1/download/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-download-0001",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();
    assert.equal(auth.permission,"ai_download");
    assert.equal(auth.price.amount_minor,100);
    assert.equal(auth.price.currency,"USD");
    assert.ok(auth.download_token.startsWith("nsp_download_"));
    const downloadResponse=await call(fx.env,new URL(auth.download_url).pathname,{token:auth.download_token});
    assert.equal(downloadResponse.status,200);
    assert.match(downloadResponse.headers.get("content-disposition"),/attachment/);
    assert.equal(downloadResponse.headers.get("cache-control"),"private, no-store");
    assert.deepEqual(Buffer.from(await downloadResponse.arrayBuffer()),fx.audio);
    const usage=fx.sqlite.prepare("SELECT event_type,price_amount_minor,currency,price_version FROM partner_ai_download_usage WHERE session_id=?").get(auth.session_id);
    assert.equal(usage.event_type,"delivered");
    assert.equal(usage.price_amount_minor,100);
    assert.equal(usage.currency,"USD");
    assert.equal(usage.price_version,"download-v1");
    const replay=await call(fx.env,new URL(auth.download_url).pathname,{token:auth.download_token});
    assert.equal(replay.status,403);
  }finally{fx.sqlite.close();}
});

test("AI download authorisation denies a song when any rightsholder has not opted in", async () => {
  const fx=makeEnvironment();
  try{
    fx.sqlite.prepare("DELETE FROM song_rightsholder_ai_consents WHERE song_rightsholder_id='holder-composition' AND use_type='ai_download'").run();
    const response=await call(fx.env,"/api/partner/v1/download/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-download-denied-01",territory:"UG"}
    });
    assert.equal(response.status,403);
    assert.match((await response.json()).error,/explicitly consent/);
  }finally{fx.sqlite.close();}
});

test("revoking the partner API credential invalidates an outstanding AI download token", async () => {
  const fx=makeEnvironment();
  try{
    const authResponse=await call(fx.env,"/api/partner/v1/download/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-download-revoke-01",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();
    fx.sqlite.prepare("UPDATE partner_credentials SET status='revoked' WHERE id='credential-staging-fixture'").run();
    const delivery=await call(fx.env,new URL(auth.download_url).pathname,{token:auth.download_token});
    assert.equal(delivery.status,403);
  }finally{fx.sqlite.close();}
});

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

    const playbackReplayResponse = await call(fx.env,new URL(auth.playback_url).pathname,{token:auth.playback_token});
    assert.equal(playbackReplayResponse.status,403);

    const rangeAuthResponse = await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-playback-range-0001",territory:"UG"}
    });
    assert.equal(rangeAuthResponse.status,201);
    const rangeAuth=await rangeAuthResponse.json();
    const rangeResponse = await call(fx.env,new URL(rangeAuth.playback_url).pathname,{
      token:rangeAuth.playback_token,headers:{Range:"bytes=2-6"}
    });
    assert.equal(rangeResponse.status,206);
    assert.deepEqual(Buffer.from(await rangeResponse.arrayBuffer()),fx.audio.subarray(2,7));
    const rangeReplay=await call(fx.env,new URL(rangeAuth.playback_url).pathname,{token:rangeAuth.playback_token,headers:{Range:"bytes=7-9"}});
    assert.equal(rangeReplay.status,403);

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
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_usage_report_batches").get().n,1);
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

test("missing R2 media does not consume a valid one-use playback token", async () => {
  const fx = makeEnvironment();
  try {
    const authResponse=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-playback-retry-0001",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();
    fx.failNextMediaGet();
    const missing=await call(fx.env,new URL(auth.playback_url).pathname,{token:auth.playback_token});
    assert.equal(missing.status,404);
    const retry=await call(fx.env,new URL(auth.playback_url).pathname,{token:auth.playback_token});
    assert.equal(retry.status,200);
    assert.deepEqual(Buffer.from(await retry.arrayBuffer()),fx.audio);
    const deliveryAudit=fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_audit_events WHERE event_type='playback_delivery_attempt' AND song_id=?").get(fx.songId);
    assert.equal(deliveryAudit.n,1);
  } finally {
    fx.sqlite.close();
  }
});

test("concurrent playback requests cannot consume the same one-use token twice", async () => {
  const fx=makeEnvironment();
  try {
    const authResponse=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"staging-playback-race-0001",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();
    const path=new URL(auth.playback_url).pathname;
    const responses=await Promise.all([
      call(fx.env,path,{token:auth.playback_token}),
      call(fx.env,path,{token:auth.playback_token})
    ]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,403]);
    const audits=fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_audit_events WHERE event_type='playback_delivery_attempt' AND song_id=?").get(fx.songId);
    assert.equal(audits.n,2);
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


test("super-admin royalty dry-run allocates a sample commercial schedule without touching artist wallets", async () => {
  const fx=makeEnvironment();
  try {
    const rightsResponse=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(rightsResponse.status,200);
    const rights=await rightsResponse.json();
    assert.equal(rights.eligible,true);

    const authResponse=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"dryrun-playback-0001",territory:"UG"}
    });
    assert.equal(authResponse.status,201);
    const auth=await authResponse.json();

    const periodStart=new Date(Date.now()-10_000).toISOString();
    const periodEnd=new Date(Date.now()+10_000).toISOString();
    const occurred=new Date(Date.now()+500).toISOString();
    const report={
      report_id:"dryrun-monthly-report-01",report_version:1,period_start:periodStart,period_end:periodEnd,
      events:[{
        partner_event_id:"dryrun-event-0001",song_id:fx.songId,
        playback_session_id:auth.session_id,rights_decision_id:rights.decision_id,
        use_type:"ai_playback",event_type:"playback_completed",occurred_at:occurred,
        territory:"UG",quantity:1,duration_seconds:25
      }]
    };
    const usageResponse=await call(fx.env,"/api/partner/v1/usage/report",{
      method:"POST",token:fx.token,body:report,headers:{"Idempotency-Key":"dryrun-idempotency-0001"}
    });
    assert.equal(usageResponse.status,201);

    const adminHeaders={Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"};
    const scheduleResponse=await call(fx.env,`/api/partner/admin/accounts/${fx.partnerId}/schedules`,{
      method:"POST",headers:adminHeaders,body:{
        agreement_id:"partner-agreement-fixture",schedule_version:"staging-test-schedule-v1",
        pricing_model:"per_event",currency:"UGX",effective_at:new Date(Date.now()-60_000).toISOString(),
        gross_basis_definition:"TEST ONLY: UGX 100 per completed AI playback event",
        deduction_rules:{deduction_bps:0},rounding_rule:"minor_unit_half_up",reporting_frequency:"monthly",
        rules:[{
          use_type:"ai_playback",event_type:"playback_completed",rate_amount_minor:100,rate_basis:"per_event",
          allocation_rule:{master_share_bps:5000,composition_share_bps:5000}
        }]
      }
    });
    assert.equal(scheduleResponse.status,201);
    const schedule=await scheduleResponse.json();

    const dryRunBody={schedule_id:schedule.schedule_id,period_start:periodStart,period_end:periodEnd,calculation_version:"staging-dry-run-v1"};
    const dryRunResponse=await call(fx.env,`/api/partner/admin/accounts/${fx.partnerId}/royalties/dry-run`,{
      method:"POST",headers:adminHeaders,body:dryRunBody
    });
    assert.equal(dryRunResponse.status,201);
    const dryRun=await dryRunResponse.json();
    assert.equal(dryRun.status,"calculated");
    assert.equal(dryRun.events_processed,1);
    assert.equal(dryRun.held_events,0);
    assert.equal(dryRun.allocations_created,2);
    assert.equal(dryRun.gross_amount_minor,100);
    assert.equal(dryRun.deductions_amount_minor,0);
    assert.equal(dryRun.net_amount_minor,100);
    assert.equal(dryRun.currency,"UGX");
    assert.equal(dryRun.royalty_calculation,"dry_run_only");
    assert.equal(dryRun.settlements,"disabled");
    assert.equal(dryRun.artist_wallet_credits,"not_created");

    const allocations=fx.sqlite.prepare("SELECT rights_category,gross_allocation_minor,net_allocation_minor FROM partner_royalty_allocations WHERE calculation_run_id=? ORDER BY rights_category").all(dryRun.run_id);
    assert.deepEqual(allocations.map(x=>[x.rights_category,x.gross_allocation_minor,x.net_allocation_minor]),[
      ["composition",50,50],["master",50,50]
    ]);
    assert.equal(fx.sqlite.prepare("SELECT balance FROM artist_wallets WHERE artist_id=?").get("artist-staging-fixture").balance,4321);
    assert.equal(fx.sqlite.prepare("SELECT earnings FROM artists WHERE id=?").get("artist-staging-fixture").earnings,1234);
    const songCounters=fx.sqlite.prepare("SELECT plays,downloads FROM songs WHERE id=?").get(fx.songId);
    assert.equal(songCounters.plays,17);
    assert.equal(songCounters.downloads,9);
    const runRecord=fx.sqlite.prepare("SELECT run_type,status FROM partner_royalty_calculation_runs WHERE id=?").get(dryRun.run_id);
    assert.equal(runRecord.run_type,"dry_run");
    assert.equal(runRecord.status,"calculated");
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_statements").get().n,0);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_settlements").get().n,0);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_royalty_adjustments").get().n,0);

    const replay=await call(fx.env,`/api/partner/admin/accounts/${fx.partnerId}/royalties/dry-run`,{
      method:"POST",headers:adminHeaders,body:dryRunBody
    });
    assert.equal(replay.status,200);
    assert.equal((await replay.json()).duplicate,true);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_royalty_calculation_runs").get().n,1);
  } finally {
    fx.sqlite.close();
  }
});

test("royalty dry-run rejects non-admin access", async () => {
  const fx=makeEnvironment();
  try {
    const response=await call(fx.env,`/api/partner/admin/accounts/${fx.partnerId}/royalties/dry-run`,{
      method:"POST",body:{schedule_id:"missing",period_start:new Date(Date.now()-1000).toISOString(),period_end:new Date().toISOString()}
    });
    assert.equal(response.status,401);
  } finally {
    fx.sqlite.close();
  }
});


test("partner catalogue search exposes only songs cleared for the partner's AI-playback grant", async () => {
  const cleared = makeEnvironment();
  const uncleared = makeEnvironment({cleared:false});
  try {
    const eligibleResponse = await call(cleared.env,"/api/partner/v1/catalogue/search?q=Staging%20Test%20Song",{
      token:cleared.token
    });
    assert.equal(eligibleResponse.status,200);
    const eligible = await eligibleResponse.json();
    assert.equal(eligible.count,1);
    assert.equal(eligible.results[0].id,cleared.songId);

    const deniedResponse = await call(uncleared.env,"/api/partner/v1/catalogue/search?q=Staging%20Test%20Song",{
      token:uncleared.token
    });
    assert.equal(deniedResponse.status,200);
    const denied = await deniedResponse.json();
    assert.equal(denied.count,0);
    assert.deepEqual(denied.results,[]);
  } finally {
    cleared.sqlite.close();
    uncleared.sqlite.close();
  }
});

test("partner API rejects oversized JSON bodies before parsing", async () => {
  const fx=makeEnvironment();
  try {
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,padding:"x".repeat(1_100_000)}
    });
    assert.equal(response.status,413);
  } finally { fx.sqlite.close(); }
});

test("partner API rejects deeply nested JSON within the byte limit", async () => {
  const fx=makeEnvironment();
  try {
    let nested={value:"x"};
    for(let i=0;i<13;i++) nested={child:nested};
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,measurement:nested}
    });
    assert.equal(response.status,400);
  } finally { fx.sqlite.close(); }
});

test("partner API rejects excessively wide JSON structures within the byte limit", async () => {
  const fx=makeEnvironment();
  try {
    const wide=Object.fromEntries(Array.from({length:1001},(_,i)=>["k"+i,i]));
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,measurement:wide}
    });
    assert.equal(response.status,400);
  } finally { fx.sqlite.close(); }
});

test("partner API rejects oversized individual JSON strings within the byte limit", async () => {
  const fx=makeEnvironment();
  try {
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,measurement:{note:"x".repeat(16_385)}}
    });
    assert.equal(response.status,400);
  } finally { fx.sqlite.close(); }
});

test("partner request quota returns 429 and records one abuse alert per window", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("INSERT INTO partner_api_quota_policies (partner_id,requests_per_minute,playback_authorizations_per_day,usage_events_per_day,media_deliveries_per_day) VALUES (?,1,1200,10000,1200)").run("partner-staging-fixture");
    const first=await call(fx.env,"/api/partner/v1/catalogue/search?q=Staging",{token:fx.token});
    assert.equal(first.status,200);
    const blocked=await call(fx.env,"/api/partner/v1/catalogue/search?q=Staging",{token:fx.token});
    assert.equal(blocked.status,429);
    assert.ok(Number(blocked.headers.get("retry-after"))>0);
    const alert=fx.sqlite.prepare("SELECT metric,limit_value,attempted_value FROM partner_api_quota_alerts WHERE partner_id=?").get("partner-staging-fixture");
    assert.equal(alert.metric,"requests_minute");
    assert.equal(alert.limit_value,1);
    assert.equal(alert.attempted_value,1);
  } finally { fx.sqlite.close(); }
});

test("partner playback authorisation daily quota is enforced per partner", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("INSERT INTO partner_api_quota_policies (partner_id,requests_per_minute,playback_authorizations_per_day,usage_events_per_day,media_deliveries_per_day) VALUES (?,120,1,10000,1200)").run("partner-staging-fixture");
    const first=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"quota-playback-first",territory:"UG"}
    });
    assert.equal(first.status,201);
    const blocked=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"quota-playback-second",territory:"UG"}
    });
    assert.equal(blocked.status,429);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_playback_sessions WHERE partner_id=?").get("partner-staging-fixture").n,1);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_quota_alerts WHERE metric='playback_authorizations_day'").get().n,1);
  } finally { fx.sqlite.close(); }
});

test("partner media delivery daily quota blocks excess streams without consuming the blocked token", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("INSERT INTO partner_api_quota_policies (partner_id,requests_per_minute,playback_authorizations_per_day,usage_events_per_day,media_deliveries_per_day) VALUES (?,120,1200,10000,1)").run("partner-staging-fixture");
    const firstAuth=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"quota-media-first-0001",territory:"UG"}
    });
    const first=await firstAuth.json();
    const firstDelivery=await call(fx.env,new URL(first.playback_url).pathname,{token:first.playback_token});
    assert.equal(firstDelivery.status,200);
    const secondAuth=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"quota-media-second-0001",territory:"UG"}
    });
    const second=await secondAuth.json();
    const blocked=await call(fx.env,new URL(second.playback_url).pathname,{token:second.playback_token});
    assert.equal(blocked.status,429);
    const session=fx.sqlite.prepare("SELECT status FROM partner_playback_sessions WHERE id=?").get(second.session_id);
    assert.equal(session.status,"authorised");
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_quota_alerts WHERE metric='media_deliveries_day'").get().n,1);
  } finally { fx.sqlite.close(); }
});

test("usage event daily quota blocks oversized reports and records abuse", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("INSERT INTO partner_api_quota_policies (partner_id,requests_per_minute,playback_authorizations_per_day,usage_events_per_day,media_deliveries_per_day) VALUES (?,120,1200,1,1200)").run("partner-staging-fixture");
    const rightsResponse=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    const rights=await rightsResponse.json();
    const playbackResponse=await call(fx.env,"/api/partner/v1/playback/authorize",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,client_request_id:"quota-usage-session-0001",territory:"UG"}
    });
    const playback=await playbackResponse.json();
    const now=Date.now();
    const start=new Date(now-60000).toISOString();
    const end=new Date(now+60000).toISOString();
    const events=["quota-event-one","quota-event-two"].map(partner_event_id=>({
      partner_event_id,song_id:fx.songId,use_type:"ai_playback",event_type:"playback_started",
      occurred_at:new Date(now).toISOString(),territory:"UG",quantity:1,duration_seconds:1,
      rights_decision_id:rights.decision_id,playback_session_id:playback.session_id
    }));
    const response=await call(fx.env,"/api/partner/v1/usage/report",{
      method:"POST",token:fx.token,
      headers:{"Idempotency-Key":"quota-usage-batch-0001"},
      body:{report_id:"quota-usage-report",report_version:1,period_start:start,period_end:end,events}
    });
    assert.equal(response.status,429);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_usage_report_batches WHERE partner_id=?").get("partner-staging-fixture").n,0);
    const alert=fx.sqlite.prepare("SELECT metric,attempted_value,limit_value FROM partner_api_quota_alerts WHERE metric='usage_events_day'").get();
    assert.equal(alert.attempted_value,2);
    assert.equal(alert.limit_value,1);
  } finally { fx.sqlite.close(); }
});

test("founder can configure and inspect a partner quota policy", async () => {
  const fx=makeEnvironment();
  try {
    const saved=await call(fx.env,"/api/partner/admin/accounts/partner-staging-fixture/quotas",{
      method:"POST",
      headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{requests_per_minute:75,playback_authorizations_per_day:800,usage_events_per_day:5000,media_deliveries_per_day:700}
    });
    assert.equal(saved.status,200);
    const status=await call(fx.env,"/api/partner/admin/accounts/partner-staging-fixture/quota-status",{
      headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal(status.status,200);
    const result=await status.json();
    assert.equal(result.policy.requests_per_minute,75);
    assert.equal(result.policy.usage_events_per_day,5000);
  } finally { fx.sqlite.close(); }
});

test("rights check does not disclose eligibility for unpublished songs", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("UPDATE songs SET approved=0,review_status='pending' WHERE id=?").run(fx.songId);
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(response.status,404);
  } finally { fx.sqlite.close(); }
});


test("partner rights decision rolls back when its audit record cannot be written", async () => {
  const fx=makeEnvironment();
  try {
    fx.env.PARTNER_DB.failAuditWrites=true;
    const response=await call(fx.env,"/api/partner/v1/rights/check",{
      method:"POST",token:fx.token,body:{song_id:fx.songId,use_type:"ai_playback",territory:"UG"}
    });
    assert.equal(response.status,500);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_rights_decisions").get().n,0);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_audit_events").get().n,0);
  } finally { fx.sqlite.close(); }
});

test("partner account creation rolls back when its audit record cannot be written", async () => {
  const fx=makeEnvironment();
  try {
    fx.env.PARTNER_DB.failAuditWrites=true;
    const response=await call(fx.env,"/api/partner/admin/accounts",{
      method:"POST",
      headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{legal_name:"Atomic Audit Test Ltd",display_name:"Atomic Audit Test"}
    });
    assert.equal(response.status,500);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_accounts WHERE display_name='Atomic Audit Test'").get().n,0);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_api_audit_events").get().n,0);
  } finally { fx.sqlite.close(); }
});


test("partner finance migration creates cash-gated AI royalty and payout ledgers without touching ordinary artist wallet", () => {
  const fx=makeEnvironment();
  try {
    const tables=fx.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
    for(const name of ["partner_billing_invoices","partner_payment_receipts","partner_ai_royalty_postings","partner_ai_artist_balances","partner_ai_artist_ledger","partner_ai_payout_methods","partner_ai_payout_requests","partner_finance_audit_events"]) {
      assert.ok(tables.includes(name), "missing "+name);
    }
    assert.equal(fx.sqlite.prepare("SELECT balance FROM artist_wallets WHERE artist_id=?").get("artist-staging-fixture").balance,4321);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_balances").get().n,0);
  } finally { fx.sqlite.close(); }
});

test("partner invoice cannot be marked paid until confirmed receipts cover its full amount", () => {
  const fx=makeEnvironment();
  try {
    const now=new Date().toISOString();
    fx.sqlite.prepare("INSERT INTO partner_billing_invoices(id,partner_id,schedule_id,invoice_number,period_start,period_end,currency,amount_minor,status,created_by) VALUES('invoice-cash-gate','partner-staging-fixture','partner-schedule-fixture','NSQ-TEST-INV-001',?,?, 'USD',1000,'issued','founder')").run("2027-01-01","2027-02-01");
    assert.throws(()=>fx.sqlite.prepare("UPDATE partner_billing_invoices SET status='paid' WHERE id='invoice-cash-gate'").run(),/confirmed receipts cover/);
    fx.sqlite.prepare("INSERT INTO partner_payment_receipts(id,partner_id,invoice_id,payment_provider,provider_reference,provider_transaction_id,idempotency_key,currency,amount_minor,status,verified_by,verified_at) VALUES('receipt-cash-gate','partner-staging-fixture','invoice-cash-gate','card_gateway','card-ref-1','card-tx-1','idem-cash-gate','USD',1000,'confirmed','verified-webhook',?)").run(now);
    fx.sqlite.prepare("UPDATE partner_billing_invoices SET status='paid',paid_at=? WHERE id='invoice-cash-gate'").run(now);
    assert.equal(fx.sqlite.prepare("SELECT status FROM partner_billing_invoices WHERE id='invoice-cash-gate'").get().status,"paid");
  } finally { fx.sqlite.close(); }
});

test("partner AI royalty posting requires confirmed cash, paid invoice and approved production allocation", () => {
  const fx=makeEnvironment();
  try {
    const now=new Date().toISOString();
    fx.sqlite.prepare("INSERT INTO partner_royalty_calculation_runs(id,partner_id,schedule_id,period_start,period_end,calculation_version,run_type,status,source_batch_ids_json,currency,gross_amount_minor,deductions_amount_minor,net_amount_minor,calculation_inputs_hash) VALUES('run-post-gate','partner-staging-fixture','partner-schedule-fixture',? ,?,'test-v1','production','approved','[]','USD',100,0,100,?)").run("2027-01-01","2027-02-01","a".repeat(64));
    fx.sqlite.prepare("INSERT INTO partner_billing_invoices(id,partner_id,schedule_id,calculation_run_id,invoice_number,period_start,period_end,currency,amount_minor,status,created_by) VALUES('invoice-post-gate','partner-staging-fixture','partner-schedule-fixture','run-post-gate','NSQ-TEST-INV-002',?,?, 'USD',100,'issued','founder')").run("2027-01-01","2027-02-01");
    fx.sqlite.prepare("INSERT INTO partner_payment_receipts(id,partner_id,invoice_id,payment_provider,provider_reference,provider_transaction_id,idempotency_key,currency,amount_minor,status,verified_by,verified_at) VALUES('receipt-post-gate','partner-staging-fixture','invoice-post-gate','card_gateway','card-ref-2','card-tx-2','idem-post-gate','USD',100,'confirmed','verified-webhook',?)").run(now);
    fx.sqlite.prepare("UPDATE partner_billing_invoices SET status='paid',paid_at=? WHERE id='invoice-post-gate'").run(now);
    fx.sqlite.prepare("INSERT INTO partner_royalty_allocations(id,calculation_run_id,song_id,rights_category,pool_amount_minor,gross_allocation_minor,deductions_minor,net_allocation_minor,currency,allocation_status,rights_snapshot_reference) VALUES('allocation-post-gate','run-post-gate',?,'master',100,100,0,100,'USD','approved','verified-rights-snapshot')").run(fx.songId);
    fx.sqlite.prepare("INSERT INTO partner_ai_royalty_postings(id,partner_id,invoice_id,payment_receipt_id,calculation_run_id,allocation_id,artist_id,amount_minor,currency) VALUES('posting-post-gate','partner-staging-fixture','invoice-post-gate','receipt-post-gate','run-post-gate','allocation-post-gate','artist-staging-fixture',100,'USD')").run();
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_royalty_postings WHERE id='posting-post-gate'").get().n,1);
    assert.throws(()=>fx.sqlite.prepare("INSERT INTO partner_ai_royalty_postings(id,partner_id,invoice_id,payment_receipt_id,calculation_run_id,allocation_id,artist_id,amount_minor,currency) VALUES('posting-duplicate','partner-staging-fixture','invoice-post-gate','receipt-post-gate','run-post-gate','allocation-post-gate','artist-staging-fixture',100,'USD')").run(),/UNIQUE constraint failed/);
    assert.throws(()=>fx.sqlite.prepare("DELETE FROM partner_ai_royalty_postings WHERE id='posting-post-gate'").run(),/cannot be deleted/);
  } finally { fx.sqlite.close(); }
});


test("AI artist finance endpoint is limited to the signed-in artist and is read-only", async () => {
  const fx=makeEnvironment();
  try{
    const otherArtistId="artist-other-fixture";
    fx.sqlite.prepare("INSERT INTO artists(id,user_id,name,earnings) VALUES(?,?,?,?)").run(otherArtistId,"other-user-fixture","Other Artist",9999);
    fx.sqlite.prepare("INSERT INTO auth_users(id,email) VALUES(?,?)").run("user-staging-fixture","artist@example.test");
    fx.sqlite.prepare("INSERT INTO auth_sessions(token,user_id,expires_at) VALUES(?,?,?)").run(
      "artist-session-fixture","user-staging-fixture",new Date(Date.now()+3600000).toISOString()
    );
    fx.sqlite.prepare("INSERT INTO auth_users(id,email) VALUES(?,?)").run("other-user-fixture","other@example.test");
    fx.sqlite.prepare("INSERT INTO partner_ai_artist_balances(artist_id,currency,available_amount_minor,lifetime_earned_minor) VALUES(?,?,?,?)").run(fx.sqlite.prepare("SELECT id FROM artists WHERE user_id=?").get("user-staging-fixture").id,"USD",2500,2500);
    fx.sqlite.prepare("INSERT INTO partner_ai_artist_balances(artist_id,currency,available_amount_minor,lifetime_earned_minor) VALUES(?,?,?,?)").run(otherArtistId,"USD",9900,9900);
    const before=fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger").get().n;
    const response=await call(fx.env,"/api/partner/finance/artist",{
      headers:{Cookie:"nile_session=artist-session-fixture",Origin:"https://nilesoniq.com"}
    });
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.success,true);
    assert.equal(result.balances.length,1);
    assert.equal(result.balances[0].available_amount_minor,2500);
    assert.equal(result.artist_id,"artist-staging-fixture");
    assert.equal(JSON.stringify(result).includes(otherArtistId),false);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger").get().n,before);
  }finally{fx.sqlite.close();}
});

test("AI finance admin endpoint denies a non-Founder even when the account is super-admin", async () => {
  const fx=makeEnvironment();
  try{
    fx.sqlite.prepare("INSERT INTO auth_users(id,email) VALUES(?,?)").run("non-founder-user-fixture","admin@example.test");
    fx.sqlite.prepare("INSERT INTO auth_sessions(token,user_id,expires_at) VALUES(?,?,?)").run(
      "non-founder-session-fixture","non-founder-user-fixture",new Date(Date.now()+3600000).toISOString()
    );
    fx.sqlite.prepare("INSERT INTO admins(id,user_id,email,role,rank,active) VALUES(?,?,?,'super_admin','super_admin',1)").run(
      "non-founder-admin-fixture","non-founder-user-fixture","admin@example.test"
    );
    const response=await call(fx.env,"/api/partner/finance/admin",{
      headers:{Cookie:"nile_session=non-founder-session-fixture",Origin:"https://nilesoniq.com"}
    });
    assert.equal(response.status,403);
    assert.match((await response.json()).error,/Founder access required/);
  }finally{fx.sqlite.close();}
});

test("Founder AI finance overview is read-only and requires an exact NileSoniq origin", async () => {
  const fx=makeEnvironment();
  try{
    const before=fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_finance_audit_events").get().n;
    const denied=await call(fx.env,"/api/partner/finance/admin",{
      headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://attacker.example"}
    });
    assert.equal(denied.status,403);
    const allowed=await call(fx.env,"/api/partner/finance/admin",{
      headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://www.nilesoniq.com"}
    });
    assert.equal(allowed.status,200);
    const result=await allowed.json();
    assert.equal(result.success,true);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_finance_audit_events").get().n,before);
  }finally{fx.sqlite.close();}
});


test("AI partner finance confirms cash before posting artist royalties and leaves ordinary wallet untouched", async () => {
  const fx=makeEnvironment();
  try {
    const now=new Date().toISOString();
    fx.sqlite.prepare("INSERT INTO partner_royalty_calculation_runs(id,partner_id,schedule_id,period_start,period_end,calculation_version,run_type,status,source_batch_ids_json,currency,gross_amount_minor,deductions_amount_minor,net_amount_minor,calculation_inputs_hash) VALUES('run-finance-live','partner-staging-fixture','partner-schedule-fixture',? ,?,'test-v1','production','approved','[]','USD',100,0,100,?)")
      .run("2027-01-01","2027-02-01","b".repeat(64));
    fx.sqlite.prepare("INSERT INTO partner_royalty_allocations(id,calculation_run_id,song_id,rights_category,payee_reference,ownership_bps,pool_amount_minor,gross_allocation_minor,deductions_minor,net_allocation_minor,currency,allocation_status,rights_snapshot_reference) VALUES('allocation-finance-live','run-finance-live',?,'master','artist-staging-fixture',10000,100,100,0,100,'USD','approved','verified-rights-snapshot')")
      .run(fx.songId);
    const invoiceResponse=await call(fx.env,"/api/partner/finance/invoices",{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{partner_id:"partner-staging-fixture",calculation_run_id:"run-finance-live",invoice_number:"NSQ-TEST-CASH-001",period_start:"2027-01-01",period_end:"2027-02-01"}
    });
    assert.equal(invoiceResponse.status,201);
    const invoice=await invoiceResponse.json();
    const receiptResponse=await call(fx.env,"/api/partner/finance/receipts",{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{invoice_id:invoice.invoice_id,payment_provider:"pesajet",provider_reference:"PESAJET-TEST-001",amount_minor:100,idempotency_key:"idem-finance-test-001"}
    });
    assert.equal(receiptResponse.status,201);
    const receipt=await receiptResponse.json();
    const premature=await call(fx.env,`/api/partner/finance/invoices/${invoice.invoice_id}/reconcile`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal((await premature.json()).status,"issued");
    const unconfirmedPost=await call(fx.env,`/api/partner/finance/invoices/${invoice.invoice_id}/post-royalties`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal(unconfirmedPost.status,409);
    const confirmed=await call(fx.env,`/api/partner/finance/receipts/${receipt.receipt_id}/confirm`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{provider_transaction_id:"PESAJET-TX-001",evidence_reference:"founder-reconciled-test"}
    });
    assert.equal(confirmed.status,200);
    const reconciled=await call(fx.env,`/api/partner/finance/invoices/${invoice.invoice_id}/reconcile`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal((await reconciled.json()).status,"paid");
    const posted=await call(fx.env,`/api/partner/finance/invoices/${invoice.invoice_id}/post-royalties`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal(posted.status,200);
    assert.equal(fx.sqlite.prepare("SELECT available_amount_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency='USD'").get("artist-staging-fixture").available_amount_minor,100);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger WHERE entry_type='royalty_credit'").get().n,1);
    assert.equal(fx.sqlite.prepare("SELECT balance FROM artist_wallets WHERE artist_id=?").get("artist-staging-fixture").balance,4321);
    const duplicate=await call(fx.env,`/api/partner/finance/invoices/${invoice.invoice_id}/post-royalties`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"}
    });
    assert.equal((await duplicate.json()).duplicate,true);
  } finally { fx.sqlite.close(); }
});

function makePesaJetSignature(rawBody) {
  return createHmac("sha256","staging-pesajet-webhook-secret").update(rawBody).digest("hex");
}
async function sendPesaJetWebhook(fx,payload,signatureOverride) {
  const rawBody=JSON.stringify(payload);
  const signature=signatureOverride || makePesaJetSignature(rawBody);
  return worker.fetch(new Request("https://staging.example/api/payments/pesajet-webhook",{
    method:"POST",
    headers:{"Content-Type":"application/json","X-Webhook-Signature":signature},
    body:rawBody
  }),fx.env,{waitUntil(){}});
}
function seedPesaJetAiInvoice(fx,{reference="NILESONIQ-AI-INVOICE-001",amount=10000,currency="UGX"}={}) {
  const invoiceId="ai-invoice-pesajet-fixture";
  fx.sqlite.prepare("INSERT INTO partner_billing_invoices(id,partner_id,schedule_id,invoice_number,period_start,period_end,currency,amount_minor,status,created_by) VALUES(?,?,?,'AI-PJ-001','2027-01-01','2027-02-01',?,?,'issued','staging-founder')")
    .run(invoiceId,fx.partnerId,"partner-schedule-fixture",currency,amount);
  const receiptId="ai-receipt-pesajet-fixture";
  fx.sqlite.prepare("INSERT INTO partner_payment_receipts(id,partner_id,invoice_id,payment_provider,provider_reference,idempotency_key,currency,amount_minor,status) VALUES(?,?,?,'pesajet',?,?,?,?,'pending')")
    .run(receiptId,fx.partnerId,invoiceId,reference,"ai-pesajet-idem-001",currency,amount);
  return {invoiceId,receiptId,reference,amount,currency};
}

test("signed PesaJet AI invoice webhook confirms exact cash, reconciles invoice and is idempotent", async () => {
  const fx=makeEnvironment();
  try {
    const seeded=seedPesaJetAiInvoice(fx);
    const payload={event:"payment.completed",reference:seeded.reference,transactionId:"PESA-AI-TX-001",amount:10000,currency:"UGX"};
    const first=await sendPesaJetWebhook(fx,payload);
    assert.equal(first.status,200);
    const firstBody=await first.json();
    assert.equal(firstBody.aiPartnerInvoice,true);
    assert.equal(firstBody.applied,true);
    assert.equal(firstBody.cash_confirmed,true);
    assert.equal(fx.sqlite.prepare("SELECT status,provider_transaction_id,verified_by FROM partner_payment_receipts WHERE id=?").get(seeded.receiptId).status,"confirmed");
    const invoice=fx.sqlite.prepare("SELECT status FROM partner_billing_invoices WHERE id=?").get(seeded.invoiceId);
    assert.equal(invoice.status,"paid");
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_payment_receipt_events WHERE receipt_id=? AND new_status='confirmed'").get(seeded.receiptId).n,1);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger").get().n,0);
    const duplicate=await sendPesaJetWebhook(fx,payload);
    assert.equal((await duplicate.json()).duplicate,true);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_payment_receipt_events WHERE receipt_id=?").get(seeded.receiptId).n,1);
  } finally { fx.sqlite.close(); }
});

test("PesaJet AI invoice webhook rejects amount and currency mismatches without confirming cash", async () => {
  for (const payloadOverrides of [{amount:9999},{currency:"USD"}]) {
    const fx=makeEnvironment();
    try {
      const seeded=seedPesaJetAiInvoice(fx);
      const response=await sendPesaJetWebhook(fx,{
        event:"payment.completed",reference:seeded.reference,transactionId:"PESA-AI-TX-MISMATCH",amount:10000,currency:"UGX",
        ...payloadOverrides
      });
      const result=await response.json();
      assert.equal(result.aiPartnerInvoice,true);
      assert.equal(result.applied,false);
      assert.equal(result.reason,payloadOverrides.amount?"amount_mismatch":"currency_mismatch");
      assert.equal(fx.sqlite.prepare("SELECT status FROM partner_payment_receipts WHERE id=?").get(seeded.receiptId).status,"pending");
      assert.equal(fx.sqlite.prepare("SELECT status FROM partner_billing_invoices WHERE id=?").get(seeded.invoiceId).status,"issued");
    } finally { fx.sqlite.close(); }
  }
});

test("ordinary PesaJet webhook references still follow the existing payment path when no AI receipt matches", async () => {
  const fx=makeEnvironment();
  try {
    const response=await sendPesaJetWebhook(fx,{
      event:"payment.completed",reference:"NILESONIQ-ORDINARY-PAYMENT-UNMATCHED",transactionId:"PESA-ORDINARY-TX-001",amount:10000,currency:"UGX"
    });
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.aiPartnerInvoice,undefined);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_payment_receipts WHERE status='confirmed'").get().n,0);
  } finally { fx.sqlite.close(); }
});

test("signed PesaJet failed AI invoice payment never creates confirmed cash", async () => {
  const fx=makeEnvironment();
  try {
    const seeded=seedPesaJetAiInvoice(fx);
    const response=await sendPesaJetWebhook(fx,{
      event:"payment.failed",reference:seeded.reference,transactionId:"PESA-AI-TX-FAILED",amount:10000,currency:"UGX"
    });
    const result=await response.json();
    assert.equal(result.aiPartnerInvoice,true);
    assert.equal(result.status,"failed");
    assert.equal(result.cash_confirmed,false);
    assert.equal(fx.sqlite.prepare("SELECT status FROM partner_payment_receipts WHERE id=?").get(seeded.receiptId).status,"failed");
    assert.equal(fx.sqlite.prepare("SELECT status FROM partner_billing_invoices WHERE id=?").get(seeded.invoiceId).status,"issued");
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger").get().n,0);
  } finally { fx.sqlite.close(); }
});

test("invalid PesaJet signature cannot confirm an AI partner invoice receipt", async () => {
  const fx=makeEnvironment();
  try {
    const seeded=seedPesaJetAiInvoice(fx);
    const response=await sendPesaJetWebhook(fx,{
      event:"payment.completed",reference:seeded.reference,transactionId:"PESA-AI-TX-BAD-SIG",amount:10000,currency:"UGX"
    },"00".repeat(32));
    assert.equal(response.status,401);
    assert.equal(fx.sqlite.prepare("SELECT status FROM partner_payment_receipts WHERE id=?").get(seeded.receiptId).status,"pending");
  } finally { fx.sqlite.close(); }
});

test("AI finance payout requests do not debit until Founder confirms a completed provider payout", async () => {
  const fx=makeEnvironment();
  try {
    fx.sqlite.prepare("INSERT INTO auth_users(id,email) VALUES(?,?)").run("user-staging-fixture","artist@example.test");
    fx.sqlite.prepare("INSERT INTO auth_sessions(token,user_id,expires_at) VALUES(?,?,?)").run(
      "artist-finance-session","user-staging-fixture",new Date(Date.now()+3600000).toISOString()
    );
    fx.sqlite.prepare("INSERT INTO partner_ai_artist_balances(artist_id,currency,available_amount_minor,lifetime_earned_minor) VALUES(?,?,1000,1000)")
      .run("artist-staging-fixture","UGX");
    const methodId="artist-payout-method-fixture";
    fx.sqlite.prepare("INSERT INTO partner_ai_payout_methods(id,artist_id,payout_provider,method_type,country_code,currency,provider_recipient_reference,masked_destination,status,verified_at) VALUES(?,?,'pesajet','ug_mobile_money','UG','UGX','provider-recipient-test','******1234','active',datetime('now'))")
      .run(methodId,"artist-staging-fixture");
    const request=await call(fx.env,"/api/partner/finance/artist/payout-requests",{
      method:"POST",headers:{Cookie:"nile_session=artist-finance-session",Origin:"https://nilesoniq.com"},
      body:{payout_method_id:methodId,amount_minor:500,idempotency_key:"artist-payout-idem-001"}
    });
    assert.equal(request.status,201);
    const payout=await request.json();
    assert.equal(fx.sqlite.prepare("SELECT available_amount_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency='UGX'").get("artist-staging-fixture").available_amount_minor,1000);
    const approved=await call(fx.env,`/api/partner/finance/payout-requests/${payout.payout_request_id}/review`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},body:{status:"approved"}
    });
    assert.equal(approved.status,200);
    const paid=await call(fx.env,`/api/partner/finance/payout-requests/${payout.payout_request_id}/confirm`,{
      method:"POST",headers:{Cookie:`nile_session=${fx.adminSession}`,Origin:"https://nilesoniq.com"},
      body:{provider_transaction_id:"PESAJET-PAYOUT-TX-1",evidence_reference:"founder-payout-reconciliation"}
    });
    assert.equal(paid.status,200);
    const balance=fx.sqlite.prepare("SELECT available_amount_minor,lifetime_paid_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency='UGX'").get("artist-staging-fixture");
    assert.equal(balance.available_amount_minor,500);
    assert.equal(balance.lifetime_paid_minor,500);
    assert.equal(fx.sqlite.prepare("SELECT COUNT(*) AS n FROM partner_ai_artist_ledger WHERE entry_type='payout_debit'").get().n,1);
  } finally { fx.sqlite.close(); }
});

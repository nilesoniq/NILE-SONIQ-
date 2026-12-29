import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const migration = readFileSync(new URL("../migrations/20261230_partner_platform_v1.sql", import.meta.url), "utf8");

test("partner routes are dispatched before the existing rights routes", () => {
  assert.match(worker, /path === "\/api\/partner" \|\| path\.startsWith\("\/api\/partner\/"\)/);
  assert.match(worker, /async function partnerApiRoute\(request, env, path\)/);
});

test("partner administration is founder/super-admin protected", () => {
  assert.match(worker, /Founder or super-admin access required/);
  assert.match(worker, /partner_agreements/);
  assert.match(worker, /partner_commercial_schedules/);
  assert.match(worker, /partner_catalogue_grants/);
});

test("partner credentials are hashed and stored, not persisted in plaintext", () => {
  assert.match(worker, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(worker, /credential_hash/);
  assert.match(worker, /api_key:token/);
  assert.match(worker, /Copy this API key now\. It will not be shown again/);
});

test("partner rights checks fail closed without partner agreement and grant", () => {
  assert.match(worker, /NO_ACTIVE_PARTNER_AGREEMENT/);
  assert.match(worker, /NO_PARTNER_CATALOGUE_GRANT/);
  assert.match(worker, /SONG_PERMISSION_NOT_VERIFIED/);
  assert.match(worker, /MASTER_OR_COMPOSITION_RIGHTS_UNVERIFIED/);
  assert.match(worker, /RIGHTSHOLDER_EVIDENCE_INCOMPLETE/);
});

test("partner schema is separate and includes audit and idempotency controls", () => {
  for (const table of [
    "partner_accounts", "partner_credentials", "partner_agreements",
    "partner_commercial_schedules", "partner_catalogue_grants",
    "partner_rights_decisions", "partner_api_audit_events", "partner_idempotency_keys"
  ]) assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  assert.match(migration, /UNIQUE \(partner_id, operation_scope, idempotency_key\)/);
  assert.match(migration, /trg_partner_api_audit_no_update/);
  assert.match(migration, /trg_partner_api_audit_no_delete/);
});

test("partner API does not write to artist earnings or PesaJet ledgers", () => {
  const start = worker.indexOf("async function partnerApiRoute");
  const end = worker.indexOf("async function rightsRoute", start);
  const api = worker.slice(start, end);
  assert.doesNotMatch(api, /UPDATE\s+artists\s+SET\s+earnings/i);
  assert.doesNotMatch(api, /INSERT\s+INTO\s+(?:artist_earnings|platform_pesajet_balance|withdrawal)/i);
});


test("licensed playback uses short-lived opaque tokens and protected R2 delivery", () => {
  assert.match(worker, /playback:authorize/);
  assert.match(worker, /nsp_play_/);
  assert.match(worker, /media_token_hash/);
  assert.match(worker, /Song rights are no longer eligible for licensed playback/);
  assert.match(worker, /Cache-Control.*private, no-store/);
  assert.match(worker, /api\/storage\/audio/);
  assert.match(worker, /External audio sources are not enabled|Song audio is not in NileSoniq managed audio storage/);
});

test("usage reports enforce idempotency, rights decisions and session references", () => {
  assert.match(worker, /usage:report/);
  assert.match(worker, /Idempotency-Key/);
  assert.match(worker, /partner_usage_report_batches/);
  assert.match(worker, /partner_usage_events/);
  assert.match(worker, /eligible NileSoniq rights decision that was valid at the reported event time/);
  assert.match(worker, /NileSoniq session valid at the reported event time/);
  assert.match(worker, /royalty_calculation:"not_run"/);
  assert.match(worker, /artist_credits:"not_created"/);
});

test("usage reports validate rights and playback at event time for delayed monthly reporting", () => {
  assert.match(worker, /datetime\(checked_at\)<=datetime\(\?\)/);
  assert.match(worker, /datetime\(valid_until\)>=datetime\(\?\)/);
  assert.match(worker, /datetime\(issued_at\)<=datetime\(\?\)/);
  assert.match(worker, /datetime\(expires_at\)>=datetime\(\?\)/);
  assert.doesNotMatch(worker, /valid_until IS NULL OR datetime\(valid_until\)>datetime\('now'\)/);
});


test("partner royalty dry-run is super-admin protected and remains separate from artist wallets", () => {
  assert.match(worker, /royalties\/dry-run/);
  assert.match(worker, /Founder or super-admin access required/);
  assert.match(worker, /run_type='dry_run'/);
  assert.match(worker, /royalty_calculation:"dry_run_only"/);
  assert.match(worker, /artist_wallet_credits:"not_created"/);
  assert.match(worker, /settlements:"disabled"/);
  const start=worker.indexOf("async function partnerApiRoute");
  const end=worker.indexOf("async function rightsRoute",start);
  const api=worker.slice(start,end);
  assert.doesNotMatch(api,/UPDATE\s+artist_wallets|INSERT\s+INTO\s+artist_wallets|UPDATE\s+artists\s+SET\s+earnings/i);
});

test("commercial schedule rules require explicit master/composition allocation splits", () => {
  assert.match(worker, /master_share_bps/);
  assert.match(worker, /composition_share_bps/);
  assert.match(worker, /must total 10000 basis points/);
  assert.match(worker, /RIGHTSHOLDER_SPLITS_NOT_VERIFIED_OR_NOT_100_PERCENT/);
});

# NileSoniq Partner API — Implementation Status, Version 1.0

**Status:** Partner API, protected playback, usage ingestion and admin-only royalty dry-run are implemented in GitHub main. Isolated Cloudflare D1/R2 staging resources are provisioned and automated runtime tests pass. The staging Worker is configured but not deployed. Production is unchanged; no public partner is connected.

## Implemented in `worker.js`

### Founder/super-admin administration

All routes below require an authenticated NileSoniq founder or super-admin session.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/partner/admin/accounts` | Register a partner account in pending status |
| POST | `/api/partner/admin/accounts/{id}/agreements` | Record an executed partner agreement with document reference and SHA-256 hash |
| POST | `/api/partner/admin/accounts/{id}/approve` | Activate a partner only after an executed, effective agreement exists |
| POST | `/api/partner/admin/accounts/{id}/schedules` | Record an active commercial schedule and optional explicit usage/allocation rules |
| POST | `/api/partner/admin/accounts/{id}/royalties/dry-run` | Calculate a non-payable partner royalty preview from accepted usage and an active schedule |
| POST | `/api/partner/admin/accounts/{id}/grants` | Issue a scoped song, artist, collection or all-eligible catalogue grant |
| POST | `/api/partner/admin/accounts/{id}/credentials` | Issue a sandbox or production credential with restricted scopes |

The credential is returned only once. The database stores its SHA-256 hash, not the plaintext key. Production credentials additionally require an active commercial schedule.

### Partner-facing endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/partner/v1/catalogue/search?q=...` | Search only songs that pass current partner grant and song-rights checks |
| POST | `/api/partner/v1/rights/check` | Check song-level eligibility for AI playback or AI training |
| POST | `/api/partner/v1/playback/authorize` | Create a five-minute, rights-checked playback session and one-time bearer token |
| GET | `/api/partner/v1/playback/{session_id}` | Deliver protected R2 audio with byte-range support and a fresh rights check |
| POST | `/api/partner/v1/usage/report` | Submit idempotent, rights-linked usage events into the partner reporting ledger |

Supported credential scopes now include `catalogue:search`, `rights:check`, `playback:authorize` and `usage:report`. New scopes are not added to existing credentials automatically.

## Rights decision requirements

A positive rights decision requires all of the following:

1. Active partner account and valid executed partner agreement.
2. Active catalogue grant for the requested use and territory.
3. A granted song-level permission for the requested AI use.
4. Both master and composition rights marked verified.
5. Verified master and composition rights records with evidence.
6. Every recorded relevant rightsholder verified with evidence.

If any requirement is missing, the API returns a denial code. It does not infer permission from upload history, artist profile, old general website terms, or legacy AI-training fields.

Every search decision and explicit rights check is recorded in `partner_rights_decisions`; API activity is written to the append-only partner audit table.

## Licensed playback and usage reporting — implemented in code, not deployed

- Playback authorisation issues a five-minute opaque token only after the existing fail-closed AI-playback rights check. The token is stored only as a SHA-256 hash and returned once.
- The playback endpoint streams audio from NileSoniq-managed R2 storage, supports byte ranges, and rechecks the partner agreement, catalogue grant, song permission, master/composition evidence and rightsholder verification before delivery. It does not return a permanent R2 URL.
- Usage reports accept up to 500 events and require an idempotency key, report ID/version, reporting period, current eligible rights-decision references, and an active playback session for AI playback events. Event IDs are unique per partner.
- Accepted usage reports are validated partner submissions, not independently audited proof of use.
- The super-admin-only dry-run endpoint reads accepted usage and explicit commercial schedule rules. Version 1 supports `per_event` and `revenue_share` schedules, per-event/per-second/per-minute/per-unit bases, explicit master/composition split basis points, verified rightsholder ownership splits and optional schedule-level deduction basis points.
- Unsupported fixed-fee, minimum-guarantee and hybrid formulas are rejected rather than guessed. Events with missing rights decisions, incomplete ownership evidence or invalid splits are held for review.
- Dry-run records use `run_type='dry_run'`; the endpoint does not create settlements, statements, payable allocations or artist wallet credits. It writes only to partner royalty preview tables and partner audit events.
- Partner self-service portal, credential rotation UI and partner webhooks remain future work.
- Independent playback measurement/anti-fraud verification and partner-side reporting reconciliation remain future work.

## Required Cloudflare configuration before any deployment

- The `partner_staging` Wrangler environment is configured with `DB` and `PARTNER_DB` pointing to the same isolated D1 database, plus a separate R2 bucket binding. It has no production routes and is not deployed automatically.
- The new `nilesoniq-partner-integration-staging` database contains the production-shaped songs, artists and rights parent tables plus the complete partner migration. It contains no copied production catalogue, users, rights or financial records.
- The earlier `nilesoniq-partner-api-staging` database was left untouched; its historical minimal parent stubs and test records remain available for traceability.
- The staging R2 bucket is separate from the production media bucket.
- Do not expose production credentials or issue real partner keys during staging.

## Validation performed

[GitHub Actions run 24](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52623585848) completed successfully. It passed Worker syntax checks, homepage inline JavaScript checks, all 11 static partner contract tests and all 5 runtime integration tests using the actual Worker handler with an isolated SQLite/D1-compatible test adapter and mock R2 media object.

See the [Partner Integration Staging Validation Report](partner-integration-staging-validation-report-2026-12-30.md) for the Cloudflare D1 schema checks and the full test coverage.

The runtime journey covers partner authentication, positive and negative rights checks, short-lived playback authorisation, protected full and range media delivery, usage ingestion, idempotent replay/conflict handling, super-admin schedule creation, a sample royalty dry-run, duplicate dry-run detection and confirmation that the test artist wallet remains unchanged.

The remote Cloudflare staging D1 schema was applied successfully. Its structure includes the full partner migration and the songs/rights parent tables required for foreign keys. The test-only commercial schedule uses a synthetic UGX 100 per completed playback event solely to verify the calculation path; it is not a proposed partner price.

## Production safety

No Cloudflare Worker deployment was performed. No production D1 migration was applied. The new D1 database and R2 bucket are staging-only resources. Existing artist earnings, withdrawals, PesaJet transactions, song records and rights records were not changed.


## Playback and usage safeguards

- Playback authorisation is limited to AI playback and cannot authorise AI training.
- Media tokens are random, opaque, returned once, hashed at rest and expire after five minutes.
- Media delivery only accepts NileSoniq-managed audio object paths under the existing `audio/` R2 prefix; external audio sources are rejected.
- Usage events must reference a current eligible rights decision. AI playback events must reference an active playback session.
- Accepted usage records are evidence for later review, not automatic royalty calculations or payment instructions.
- No existing artist earnings, payout, withdrawal or PesaJet tables are written by these endpoints.

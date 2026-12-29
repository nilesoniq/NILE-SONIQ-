# NileSoniq Partner API — Implementation Status, Version 1.0

**Status:** Initial guarded API implementation committed to GitHub main. Not deployed. Not yet connected to a public partner.

## Implemented in `worker.js`

### Founder/super-admin administration

All routes below require an authenticated NileSoniq founder or super-admin session.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/partner/admin/accounts` | Register a partner account in pending status |
| POST | `/api/partner/admin/accounts/{id}/agreements` | Record an executed partner agreement with document reference and SHA-256 hash |
| POST | `/api/partner/admin/accounts/{id}/approve` | Activate a partner only after an executed, effective agreement exists |
| POST | `/api/partner/admin/accounts/{id}/schedules` | Record an active commercial schedule under an executed agreement |
| POST | `/api/partner/admin/accounts/{id}/grants` | Issue a scoped song, artist, collection or all-eligible catalogue grant |
| POST | `/api/partner/admin/accounts/{id}/credentials` | Issue a sandbox or production credential with restricted scopes |

The credential is returned only once. The database stores its SHA-256 hash, not the plaintext key. Production credentials additionally require an active commercial schedule.

### Partner-facing endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/partner/v1/catalogue/search?q=...` | Search only songs that pass current partner grant and song-rights checks |
| POST | `/api/partner/v1/rights/check` | Check song-level eligibility for AI playback or AI training |

Supported credential scopes in this first implementation are `catalogue:search` and `rights:check`.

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

## Not implemented yet

These features are deliberately not represented as live:

- Licensed audio delivery, short-lived media playback tokens and playback-session lifecycle.
- Usage-report ingestion and idempotent event validation.
- Royalty calculation, statements, partner settlement and artist credits.
- Partner self-service portal, credential rotation UI and partner webhooks.
- Automated end-to-end tests against a deployed Worker and real authentication sessions.

The usage-report endpoint is not enabled. No partner credentials have been issued by this code change.

## Required Cloudflare configuration before any deployment

- Add a D1 binding named `PARTNER_DB` to the partner tables database.
- The partner tables, songs and rights records must be in the same D1 database for the declared foreign keys and rights queries to work. For production, configure `PARTNER_DB` to the same D1 database used by the Worker’s `DB` binding, after the approved production migration has been applied.
- For staging runtime tests, use a full isolated copy of the application schema and test data. The current `nilesoniq-partner-api-staging` database contains the partner tables and minimal parent-table stubs only; it is not a complete application clone and cannot yet run catalogue rights checks end to end.
- Do not expose production credentials or issue real partner keys during staging.

## Validation performed

GitHub Actions run 7 completed successfully. It passed:

- `node --check worker.js`
- Inline JavaScript syntax checks in `index.html`
- Partner API contract tests covering route dispatch, founder/super-admin protection, credential hashing, fail-closed rights checks, schema guardrails and separation from artist/PesaJet financial ledgers.

These are syntax and static contract checks. They are not a live Worker integration test.

## Production safety

No Cloudflare Worker deployment was performed. No production D1 migration was applied. Existing artist earnings, withdrawals, PesaJet transactions, song records and rights records were not changed by this GitHub code update.

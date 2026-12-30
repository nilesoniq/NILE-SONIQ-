# NileSoniq Partner Platform — Staging Migration Validation Report

**Date:** 2026-12-30  
**Migration:** `migrations/20261230_partner_platform_v1.sql`  
**Result:** Schema installation and selected database-constraint tests passed in an isolated D1 staging database.

## Environment and safety

- Created a dedicated Cloudflare D1 database named `nilesoniq-partner-api-staging`.
- Did not use or modify the existing `nilesoniq-staging` database because it already contains other application tables and data.
- Did not modify the production D1 database.
- Did not deploy or change any Worker.
- No production songs, artist records, rights records, earnings, balances, withdrawals, or PesaJet records were copied or changed.

The staging database contains only minimal parent-table stubs for `songs(id)`, `artists(id)`, and `song_rightsholders(id)`, with TEXT primary keys. These were created solely to validate the migration's foreign-key declarations. This is a schema/constraint test environment, not a production-data clone.

## Migration results

| Check | Result |
|---|---:|
| Partner tables created | 17 |
| Partner lookup indexes created | 23 |
| Append-only audit triggers created | 2 |
| SQL migration statements processed | 42 |
| SQL statement failures | 0 |
| Foreign-key violations reported | 0 |

## Constraint tests

The following tests were executed against the isolated staging database:

- A test partner account and valid sandbox credential were accepted.
- An unsupported credential environment value was rejected by the CHECK constraint.
- The first idempotency key was accepted; a duplicate key for the same partner and operation scope was rejected by the UNIQUE constraint.
- A partner API audit event was accepted.
- Updating or deleting that audit event was rejected by the append-only triggers.

Test-only records remain in the isolated staging database for traceability. No test records were inserted into production.

## Production verification

A read-only check of the production database confirmed that no `partner_*` tables have been installed there. The existing parent tables `songs`, `artists`, and `song_rightsholders` each have a TEXT primary-key `id`, matching the referenced key types in the migration.

## Limitations and remaining work

This validation proves that the current migration can create its 17 tables, indexes and triggers in D1 and that selected constraints behave as expected. It does **not** yet prove:

- that all foreign-key relationships work against a full copy of the production schema and data;
- that the Partner API Worker routes are implemented or integrated;
- that song-level rights decisions, territory checks, playback authorization, usage ingestion, or royalty calculations work end to end;
- that partner settlement or artist payments are ready.

Before production use, the team must review the schema against the full rights schema, add and test application-level authorization rules, run end-to-end Worker tests, review the commercial schedules, and obtain explicit approval for any production migration.

**Conclusion:** Staging schema validation passed. Production remains unchanged and the Partner API is not live.


## Partner API runtime validation addendum — 2026-12-30

**Status:** Staging validation passed for the checks listed here. This is not production-release approval.

### Isolated staging environment

- Worker: `nile-soniq-auth-partner-staging` at `https://nile-soniq-auth-partner-staging.nilesoniq.workers.dev`.
- D1: isolated `nilesoniq-partner-integration-staging`; R2: isolated `nilesoniq-partner-staging-media`.
- Staging Wrangler environment explicitly uses `routes = []` and `workers_dev = true`.
- Only synthetic partner, agreement, credential and song fixtures were used. No production catalogue, artist, rights, credentials, wallet or payout records were copied or modified.

### Live HTTP validation

Manual GitHub Actions run [52665769946](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52665769946), commit `70f7d6552a65020f7b95f4ac93e66184dc08e333`, passed:

| Check | Result |
|---|---|
| Unauthenticated catalogue request | HTTP 401 |
| Authenticated partner rights-check | HTTP 200 |
| Uncleared synthetic song rights decision | `eligible=false`, `SONG_PERMISSION_NOT_VERIFIED` |
| Uncleared song catalogue search | HTTP 200, zero results |
| Playback authorization for uncleared song | HTTP 403 |

### Usage reporting and duplicate protection

The actual Worker fetch handler was exercised in the isolated Node.js SQLite/D1 integration harness with mock R2:

- A synthetic completed playback session and valid rights decision were used for a usage report.
- First report was accepted (HTTP 201) with one event.
- Exact replay using the same idempotency key was identified as a duplicate and did not add a second event.
- Reusing that key with a changed payload returned HTTP 409.
- Assertions confirmed one usage event and one report batch; royalty calculation remained `not_run`, and artist credits were `not_created`.

### Royalty dry-run and financial isolation

A super-admin-only royalty dry-run was exercised against the actual Worker handler using isolated in-memory SQLite fixtures:

- Test-only schedule: UGX 100 for one synthetic completed AI-playback event.
- Calculation created two allocations: UGX 50 master and UGX 50 composition.
- Response marked it `dry_run_only`; settlements were disabled and artist wallet credits were not created.
- Repeating the same dry-run returned the existing calculation as a duplicate.
- Assertions confirmed the sentinel artist wallet balance (UGX 4,321), artist earnings (UGX 1,234), song plays (17), and downloads (9) were unchanged.
- No partner statements, settlements or royalty adjustments were created.
- A separate test confirmed non-admin access is rejected.

**Important limitation:** usage-report and royalty dry-run checks ran through the real Worker request handler in the isolated SQLite/D1 test harness, not as live HTTP requests against the deployed staging Worker. The harness uses mock R2. Live staging HTTP covered authentication, rights denial, catalogue exclusion and playback denial.

### Latest automated validation

GitHub Actions run [52666149300](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52666149300), commit `106d966fa46c249d79a3d2d5f8b2d0fe1ca07fc3`:

- Worker syntax validation: passed.
- Partner API contract tests: 11 passed, 0 failed.
- Isolated Worker integration tests: 6 passed, 0 failed.
- Staging environment isolation checks: passed.
- Rights workflow code checks: [52666149325](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52666149325), passed.

### Production release boundary

This report does not authorize production deployment, external partner credentials, catalogue grants, commercial schedules, artist royalty posting, settlements or payouts. Before production consideration, complete legal review and execution of partner/artist rights agreements, review the production migration, add live staging HTTP coverage for usage-report ingestion and admin royalty dry-run where safe, and obtain explicit owner approval for every production migration or deployment.

No artist balances, existing financial ledgers, PesaJet transactions, withdrawals, settlements or payouts were changed by these tests.


## Live staging usage and royalty HTTP validation — 2026-12-30

**Result:** Passed in GitHub Actions run [52693133368](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52693133368), commit `57e04a6d334be453403c02ea80a172396df5bd24` (the workflow changes were already present in the final run's checked-out main revision).

The run exercised the deployed staging Worker over HTTPS using temporary sandbox credentials and synthetic-only records:

| Live check | Observed result |
|---|---|
| Eligible synthetic song rights check | HTTP 200, `eligible=true` |
| Playback authorization | HTTP 201; a short-lived session was issued for the synthetic song |
| Usage report submission | HTTP 201; one event accepted |
| Exact replay with same idempotency key and payload | HTTP 201; marked duplicate, same batch ID returned |
| Reuse of idempotency key with changed payload | HTTP 409 |
| Partner royalty dry-run | HTTP 201; one event processed, zero held, two allocations created |
| Dry-run amount | UGX 100 gross, UGX 0 deductions, UGX 100 net; 50/50 master/composition split from the synthetic schedule |
| Settlement and artist credits | Explicitly disabled / not created |

The live royalty response returned `royalty_calculation=dry_run_only`, `settlements=disabled`, `artist_wallet_credits=not_created`, and `existing_artist_earnings_untouched=true`.

### Independent post-run isolation checks

The workflow queried the staging D1 database after the live requests and verified:

- Synthetic artist earnings remained UGX 1,234.
- Synthetic artist wallet balance remained UGX 4,321.
- Synthetic song play count remained 17 and download count remained 9.
- No partner statements, settlements or royalty adjustments were created.
- The temporary partner sandbox credential was revoked.
- The temporary super-admin test session, admin row and auth user were deleted (zero remaining).

Only synthetic records in the isolated staging database were used. The test-only rights evidence and schedule are explicitly labelled synthetic and are not legal evidence, actual artist consent, or a commercial rate proposal. Synthetic usage and dry-run records remain in staging for audit traceability.

**Final live staging status:** Authentication, fail-closed rights, catalogue exclusion, playback denial, eligible synthetic playback authorization, usage ingestion, idempotency, royalty dry-run, and financial isolation all passed against the deployed staging Worker. Production deployment remains separate and requires explicit owner approval and completed legal/rights review.

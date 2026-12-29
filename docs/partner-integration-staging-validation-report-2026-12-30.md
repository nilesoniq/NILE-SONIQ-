# NileSoniq Partner API — Isolated Integration Staging Report

**Date:** 30 December 2026  
**Status:** Staging schema provisioned; Worker runtime integration suite passed in GitHub Actions. The dedicated staging Worker has not been deployed.

## Isolated Cloudflare resources

- D1 database: `nilesoniq-partner-integration-staging`
- R2 bucket: `nilesoniq-partner-staging-media`
- Wrangler environment: `partner_staging`
- Separate Worker name configured for a future staging deployment: `nile-soniq-auth-partner-staging`
- No production routes are assigned to this environment.
- The `DB` and `PARTNER_DB` bindings point to the same isolated D1 database because partner foreign keys reference songs, artists and rightsholder records.

The staging database was built from the production-shaped `songs`, `artists` and rights table definitions plus the complete Partner Platform migration. It contains no copied production songs, artists, users, rights evidence, credentials, partner records, usage events or financial data.

The earlier `nilesoniq-partner-api-staging` database was not modified; its earlier minimal parent stubs and validation records remain intact.

## Remote D1 checks

- Full staging schema applied successfully.
- `PRAGMA foreign_key_check` returned zero violations.
- Confirmed presence of partner accounts, credentials, agreements, grants, rights decisions, playback sessions, usage reports/events, schedule rules, royalty calculation runs, allocations, statements and settlements tables.
- Confirmed the new staging catalogue, rights and partner tables are empty after schema setup.
- A test-only wallet sentinel exists only in the automated test fixture; no real wallet records were copied.

## Automated Worker integration tests

GitHub Actions workflow: [Rights workflow code checks](https://github.com/nilesoniq/NILE-SONIQ-/actions)

The workflow runs:
1. Worker JavaScript syntax check.
2. Homepage inline JavaScript syntax checks.
3. Eleven partner API static contract tests.
4. Five runtime integration tests that import and execute the actual `worker.js` fetch handler with an isolated SQLite/D1-compatible adapter and mock R2 object storage.

The runtime tests cover:
- Partner bearer credential authentication.
- Positive and negative song rights checks.
- Five-minute playback authorisation.
- Protected audio streaming and byte-range requests.
- Rejection of missing and incorrect media tokens.
- Usage report acceptance, idempotent replay and changed-payload conflict.
- Super-admin commercial schedule creation with explicit master/composition splits.
- Royalty dry-run calculation and duplicate-run detection.
- Confirmation that the test artist wallet remains unchanged and no settlement is created.

## Sample dry-run result

The integration test uses a synthetic schedule marked TEST ONLY: UGX 100 per completed AI playback event, split 50% to master rights and 50% to composition rights. This is only a test fixture and is not a recommended or approved commercial rate.

Expected and verified test result:
- Gross: UGX 100
- Master allocation: UGX 50
- Composition allocation: UGX 50
- Deductions: UGX 0
- Net preview: UGX 100
- Artist wallet credit: none
- Partner settlement: none

The dry-run endpoint rejects unsupported fixed-fee, minimum-guarantee and hybrid formulas rather than inventing their calculation rules. Incomplete rights or ownership evidence is held for review.

## Important limits

- The automated runtime suite executes the actual Worker handler, but its D1 adapter and R2 object are local test doubles. It is not yet a live request against a deployed Cloudflare Worker.
- The remote Cloudflare D1 schema was validated independently; no production data was copied into it.
- The separate staging Worker is configured in Wrangler but has not been deployed.
- No production Worker was deployed, no production D1 migration was applied, and no production R2 bucket was modified.
- Royalty calculation remains dry-run only. Statements, settlements and artist wallet credits are not enabled.

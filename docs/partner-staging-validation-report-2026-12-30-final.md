# NileSoniq Partner API — Staging Validation Report

**Date:** 30 December 2026  
**Repository:** `nilesoniq/NILE-SONIQ-`  
**Branch:** `main`  
**Initial validation commit:** `cd2b1c51537ea1ef70832632bca51e686eaa488f`  
**Catalogue test commit:** `57a7fbd0060a1d4cdf1dd384fa57e4d58ba79577`  
**Workflow update commit:** `3d525e59a07eb0452aaa310e3c63c258b09a3682`  
**GitHub Actions run:** [Partner API staging smoke tests #1](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52659780423)  
**Staging Worker:** `nile-soniq-auth-partner-staging`  
**Staging database:** `nilesoniq-partner-integration-staging`

## 1. Executive result

**PASS — automated isolated partner API test suite, including catalogue-search filtering.**

GitHub Actions run #1 completed successfully. The single job, **Isolated partner API smoke tests**, passed. All workflow steps passed, including Worker syntax validation, partner API contract tests, runtime integration tests, and staging-environment isolation checks.

This is a successful automated code/integration validation. It is **not** certification that the live Cloudflare staging HTTP endpoints have passed authenticated end-to-end testing, and it is not approval to connect a real commercial partner.

## 2. Checks that passed

| Check | Result | What was exercised |
|---|---|---|
| Worker syntax | PASS | `node --check worker.js` |
| Partner API contract suite | PASS | `tests/partner-api-contract.test.mjs` |
| Worker runtime integration suite | PASS | `tests/partner-api-integration.test.mjs` using Node SQLite adapter |
| Rights fail-closed behavior | PASS | Rights check denies a test song when song-level rights evidence/permission is incomplete |
| Rights-cleared test path | PASS | Synthetic, in-memory fixture with verified test-only master/composition evidence and AI-playback permission |
| Playback authorization and delivery | PASS | Short-lived playback token, protected media response, private/no-store response, byte-range delivery |
| Invalid playback access | PASS | Missing token rejected; incorrect playback token rejected |
| Usage report idempotency | PASS | First report accepted; replay identified as duplicate; changed payload using same idempotency key rejected |
| Royalty dry-run | PASS | Synthetic UGX 100/event schedule generated master/composition allocations in the test database |
| Financial isolation | PASS | Test asserts no artist wallet credit and no settlement creation |
| Dry-run replay | PASS | Repeated dry-run does not create a second calculation run |
| Admin access control | PASS | Unauthenticated royalty dry-run request rejected |
| Catalogue search filtering | PASS | New integration test confirms a rights-cleared synthetic song is returned and an uncleared song is excluded from results |
| Staging route isolation | PASS | Workflow confirms `routes = []`, `workers_dev = true`, expected staging Worker name, D1 database and R2 bucket configuration |

The runtime integration file now contains six tests covering these scenarios, including catalogue search filtering. GitHub Actions run [#52660954778](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52660954778) completed successfully after this addition. The workflow also ran the separate contract test suite successfully.

## 3. Test boundaries and interpretation

The runtime suite imports and executes the real `worker.js` fetch handler. It uses an isolated in-memory SQLite database and a mocked R2 media bucket. The tests create synthetic partner, agreement, credential, song, rights and usage fixtures inside that temporary test environment.

Therefore:

- No production artist wallet, payout, PesaJet transaction, or catalogue record was used or changed by this test run.
- The royalty rate of UGX 100 per completed event and 50/50 master/composition split is a **test fixture only**, not an approved NileSoniq partner price.
- The test proves the Worker handler's behavior against the test adapter; it does not prove that the deployed Cloudflare Worker can successfully serve every tested route over live HTTP.
- The staging-environment check validates the Wrangler configuration in the repository; it does not independently prove live Cloudflare routing behavior.
- The automated suite does not currently exercise catalogue search results. Search visibility and filtering need a separate explicit test.
- The automated royalty test uses an in-memory fixture; it does not run a commercial settlement against the staging D1 database.

## 4. Separate staging resources and fixture status

The separate staging environment was previously deployed successfully as:

- Worker: `nile-soniq-auth-partner-staging`
- D1: `nilesoniq-partner-integration-staging`
- R2: `nilesoniq-partner-staging-media`
- Wrangler environment: `partner_staging`
- Production routes: explicitly empty in the staging configuration.

The staging D1 contains synthetic QA setup rows for a test partner, test agreement, test credential, test catalogue song and test AI-playback grant. A read-only check confirmed these rows and zero usage events at the time of that check.

**Credential caveat:** the credential row seeded in staging D1 was previously found not to match the Worker’s required sandbox bearer-token format. An attempt to correct it was blocked. The successful GitHub Actions run does not depend on that D1 credential row: its integration tests create their own valid, ephemeral test credential in the in-memory database. Consequently, the staging D1 credential is not yet validated for live authenticated requests.

## 5. Live staging check status\n\nA manual-only live staging smoke-test path has been added to the workflow. It uses the existing repository secret `CLOUDFLARE_PARTNER_STAGING_TOKEN`, creates a temporary random sandbox token at runtime, stores only its SHA-256 hash in the isolated staging D1 credential row, and then checks unauthenticated rejection, authenticated rights denial for the synthetic uncleared song, exclusion from catalogue search, and playback denial. The token is masked and is not committed to source.\n\n**This live path has not yet been executed.** The current successful push-triggered run executed the automated SQLite/D1-adapter tests and configuration checks; the live checks are gated to a manual `workflow_dispatch` run. An attempt to access the Worker URL through the available web inspection route was not successful, so no live HTTP result is claimed.\n\n## 6. Remaining work before partner onboarding

1. **Repair and validate the staging D1 sandbox credential** using a controlled, temporary test secret. Do not expose the secret in logs or commit it to GitHub.
2. **Run live authenticated HTTP checks** against the deployed staging Worker for authentication, rights check, playback authorization/delivery, usage reporting, duplicate handling and admin-only dry-run.
3. **Add catalogue-search tests** proving that uncleared or unlicensed songs are not disclosed to partners, and that eligible results respect the partner's grants and scopes.
4. **Exercise usage and royalty dry-run against staging D1** with clearly synthetic records, then verify that no artist wallet credits, settlements or payouts are created.
5. **Review partner commercial schedules and agreements** with the appropriate legal/business reviewers. No synthetic rate or fixture agreement should be treated as a real contract.
6. **Complete rights-holder verification and song-by-song consent** before any real song is made eligible for partner AI playback or training. AI playback and AI training remain separate permissions.
7. **Obtain explicit founder approval before any production change**, real partner credential issuance, real partner onboarding, or activation of settlements.

## 7. Production safety decision

**Recommendation: keep partner integration in staging. Do not onboard a real partner or enable production royalty settlements yet.**

The automated suite is green, which is a meaningful engineering milestone. The remaining items are live staging verification, catalogue-search coverage, staging-D1 validation, and legal/rights/commercial readiness. Production data and existing artist earnings flows must remain untouched until those gates are satisfied and separately approved.

---
*Prepared from the GitHub Actions run, the current repository workflow and integration-test source, and the previously verified isolated staging-resource configuration. This report distinguishes automated test results from live Cloudflare endpoint verification.*

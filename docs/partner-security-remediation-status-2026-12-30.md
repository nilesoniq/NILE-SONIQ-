# Partner API security remediation status — 30 December 2026

## Changes committed to GitHub main

- Partner API JSON request bodies are streamed and capped at 1 MiB before parsing; oversized partner requests return HTTP 413. Parsed JSON is also bounded to depth 12, 20,000 visited nodes, 1,000 entries per object/array, and 16 KiB per string. Invalid UTF-8, malformed JSON, arrays/scalars at the root, and structures exceeding these bounds are rejected before partner business logic.
- Partner credential issuance now sets a 90-day expiry.
- Founder/super-admin credential lifecycle endpoints were added:
  - `POST /api/partner/admin/credentials/{credential_id}/revoke`
  - `POST /api/partner/admin/credentials/{credential_id}/rotate`
  Rotation revokes the old credential and returns a newly generated key once.
- Partner admin mutations require an authenticated NileSoniq session and an exact NileSoniq Origin.
- Playback bearer hashes are compared using a fixed-length comparison. A media object is fetched from R2 before the token is consumed, so a missing object does not burn the token. Delivery then atomically consumes the one-response session and writes a `playback_delivery_attempt` audit event in the same D1 batch. The same bearer cannot be replayed for another full-file or range request.
- Rights checks now return 404 for songs that are not approved/published, matching catalogue and playback visibility.
- CORS preflight now permits the required `Idempotency-Key` and `X-Request-ID` headers.
- Partner API audit insert failures now throw instead of being silently swallowed. Critical partner state changes and their audit rows are committed together in D1 batches, including credential lifecycle actions, rights decisions, playback authorisation, usage acceptance, partner/grant/schedule changes and royalty dry-run status transitions.

## Additional remediation completed on 30 December 2026

### Cloudflare edge rate limiting

A zone-level `http_ratelimit` entry-point ruleset is now active for `nilesoniq.com` and `www.nilesoniq.com`:

- Match: paths beginning `/api/partner/` only.
- Counter: Cloudflare data-centre plus source IP.
- Threshold: 30 requests per 10 seconds per source IP.
- Mitigation: block for 10 seconds.
- Response: HTTP 429 with a JSON retry message.
- The rule does not match ordinary music, news, artist or homepage paths.

The zone is on Cloudflare Free, which currently allows one custom rate-limiting rule. This is a shared per-IP baseline, not separate per-partner quotas; partners behind the same NAT share a counter. More granular per-credential quotas and distinct thresholds require an application/edge design beyond this single rule. The rule was confirmed present and enabled through a read-back of the zone ruleset. A live 429 load test has not been run.

### Atomic D1 audit commits

Critical partner state changes now use D1 `batch()` to commit the state write and its audit record in one SQLite transaction, including partner creation, agreement/schedule/grant creation, partner activation, credential issuance/revocation/rotation, rights decisions, playback authorisation, and usage-report acceptance.

Royalty dry-runs now create a `review_required` run plus a `dry_run_started` audit record together. The run is promoted to its final status only in a batch with the completion audit record. If allocation processing fails before finalisation, it remains in the non-payable review-required state with the start audit entry for reconciliation. No artist wallet or settlement writes were added.

## Still open — production remains NO-GO

1. **Rate-limit validation and alert operations remain open.** The existing Cloudflare Free-plan edge rule is active at 30 requests per 10 seconds per source IP for `/api/partner/`. Per-partner application quotas are now implemented and tested in staging, with founder/super-admin configuration and quota-status/alert inspection. A live edge 429 load test and operational alert delivery/ownership are still required. Do not rely on D1-only counters as a substitute for edge protection.
2. **Playback delivery policy needs partner-client compatibility testing.** The one-response token policy remains: a client must request the complete file or one byte range per issued token. A client that needs multiple range requests must obtain a fresh authorization token for each request. The staging integration suite now also verifies that a missing R2 object does not consume the token and that successful delivery is audited. Confirm compatibility with intended partner players before production.
3. **Audit atomicity and independent review:** the critical partner state transitions identified in the remediation work now use D1 batches with their audit rows. Review remaining standalone audit paths and failure handling during independent security testing.
4. **Security tests:** automated integration tests now cover quota enforcement and alerts as well as oversized/complex bodies, rights fail-closed behavior, playback token replay/range behavior, usage idempotency and audit rollback. Obtain an independent penetration test and run a live edge rate-limit test before production.
5. **Production rights, legal agreements, pricing, partner onboarding, production D1 migration/bindings, and operational monitoring remain separate approval gates.**


### Playback delivery hardening and staging verification

- R2 media is now fetched before the one-use playback session is consumed. If the object is missing, the valid token remains available for a retry.
- The session consumption and a `playback_delivery_attempt` audit event are committed together in one D1 batch. The conditional session update remains the concurrency gate: only one simultaneous request can consume a token.
- Full-file delivery and one byte-range delivery remain supported. Reusing the same bearer for a second request, including a second range, is denied. Partners requiring multiple range requests must request a fresh authorisation for each range.
- Automated tests cover successful full-file delivery, range delivery, replay denial, missing-object retry, and simultaneous replay (exactly one request succeeds).
- GitHub Actions code checks passed: [run 52718429316](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52718429316).
- Isolated staging Worker deployment passed: [run 52718429246](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52718429246).
- Live staging smoke suite passed, including authenticated rights checks, synthetic usage reporting, royalty dry-run, financial-isolation checks and cleanup: [run 52718544151](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52718544151).

Additional request-body validation tests now pass in GitHub Actions: [run 52719586444](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52719586444). They cover deep nesting, excessive object width and oversized individual strings within the overall 1 MiB request limit. These tests validate the staging implementation only. They are not a production penetration test or proof that a real external partner's player supports the one-range-per-token contract.

## Safety boundary

These commits change GitHub source and tests only. They do not deploy the production Worker, change production D1, issue real partner credentials, enable real partner traffic, or enable royalty settlements. Partner API must remain staging-only until the open items above are completed and the owner explicitly approves each production change.


### Per-partner quotas and abuse monitoring

- Added `partner_api_quota_policies` for founder/super-admin-configurable limits, `partner_api_quota_counters` for atomic per-partner windows, and append-only `partner_api_quota_alerts` for one alert per partner/metric/window.
- Default technical safeguards: 120 authenticated partner API requests per UTC minute, 1,200 playback authorisations per UTC day, 10,000 usage-report events per UTC day, and 1,200 media deliveries per UTC day. These are not commercial entitlements or royalty terms.
- Exceeded limits return HTTP 429 with `Retry-After`; counters use atomic upserts to prevent concurrent overrun.
- Founder/super-admin endpoints: `POST /api/partner/admin/accounts/{partner_id}/quotas` and `GET /api/partner/admin/accounts/{partner_id}/quota-status`.
- Unit/integration tests passed for request throttling, playback authorisation, usage-event batch size, media delivery, alert creation and quota configuration/status: [run 52720376788](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52720376788).
- The quota migration is applied only to the isolated partner staging D1 by the staging deployment workflow. No production D1 migration or production Worker deployment was performed.
- Full staging smoke run passed, including authenticated rights checks, usage reporting, royalty dry-run, financial isolation and cleanup: [run 52720373634](https://github.com/nilesoniq/NILE-SONIQ-/actions/runs/52720373634).
- Details: [Partner quota controls](partner-quota-controls-2026-12-30.md).

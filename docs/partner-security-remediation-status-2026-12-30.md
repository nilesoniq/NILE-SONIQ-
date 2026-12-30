# Partner API security remediation status — 30 December 2026

## Changes committed to GitHub main

- Partner API JSON request bodies are streamed and capped at 1 MiB before parsing; oversized partner requests return HTTP 413.
- Partner credential issuance now sets a 90-day expiry.
- Founder/super-admin credential lifecycle endpoints were added:
  - `POST /api/partner/admin/credentials/{credential_id}/revoke`
  - `POST /api/partner/admin/credentials/{credential_id}/rotate`
  Rotation revokes the old credential and returns a newly generated key once.
- Partner admin mutations require an authenticated NileSoniq session and an exact NileSoniq Origin.
- Playback bearer hashes are compared using a fixed-length comparison. A successful media response atomically consumes the session, so the same bearer cannot be replayed for another full-file or range request.
- Rights checks now return 404 for songs that are not approved/published, matching catalogue and playback visibility.
- CORS preflight now permits the required `Idempotency-Key` and `X-Request-ID` headers.
- Partner API audit insert failures now throw instead of being silently swallowed. This prevents the Worker from reporting a successful response when the audit write fails, but it is not yet an atomic transaction with every preceding business write; this needs a transaction review.

## Still open — production remains NO-GO

1. **Cloudflare edge rate limits and partner quotas are not configured by these code commits.** Apply and test Cloudflare rate-limiting rules for `/api/partner/v1/*` at the zone edge, with separate sensible thresholds for catalogue search, rights checks, playback authorization, media delivery, and usage reports. Add per-partner quota monitoring and alerts. Do not rely on D1-only counters as a substitute for edge protection.
2. **Playback delivery policy needs partner-client compatibility testing.** The new one-response token policy means a client must request the complete file or one byte range per issued token. A client that needs multiple range requests must obtain a fresh authorization token for each request. Confirm this is compatible with intended partner players before production.
3. **Audit atomicity:** critical writes and their audit rows should be committed together where supported; otherwise use a durable outbox/reconciliation pattern. Current fail-visible behavior alone does not guarantee rollback of an earlier write.
4. **Security tests:** run staging HTTP tests for credential rotation/revocation, expiry, oversized bodies, cross-origin admin requests, token replay/range behavior, audit-store failure, and edge rate limits. Then obtain an independent penetration test.
5. **Production rights, legal agreements, pricing, partner onboarding, production D1 migration/bindings, and operational monitoring remain separate approval gates.**

## Safety boundary

These commits change GitHub source and tests only. They do not deploy the production Worker, change production D1, issue real partner credentials, enable real partner traffic, or enable royalty settlements. Partner API must remain staging-only until the open items above are completed and the owner explicitly approves each production change.

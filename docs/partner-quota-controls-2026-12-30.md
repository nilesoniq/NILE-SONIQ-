# NileSoniq Partner API quotas and abuse monitoring

**Date:** 30 December 2026  
**Scope:** Partner API staging implementation. This is an operational abuse-control layer, not a commercial pricing or royalty schedule.

## Default technical safety limits

Limits are applied per partner account, not per credential. Multiple credentials for the same partner share the same counters.

| Metric | Default limit | Window |
|---|---:|---|
| Authenticated partner API requests | 120 | UTC minute |
| Playback authorisations | 1,200 | UTC day |
| Accepted usage-report events | 10,000 | UTC day |
| Successful media deliveries | 1,200 | UTC day |

These defaults are temporary technical safeguards. They are not commercial entitlements, billing limits, guaranteed service levels, or royalty terms. Founder/super-admin can set partner-specific values using the authenticated admin API.

## Enforcement

- Exceeded quotas return HTTP 429 with Retry-After and PARTNER_QUOTA_EXCEEDED.
- Counter increments use a single atomic SQLite upsert so concurrent requests cannot exceed the configured limit.
- Usage-report event quota is reserved after event validation and before insertion. Duplicate idempotent replays do not consume event quota. Failed report insertion releases its reservation.
- Playback authorisation quota is reserved before the rights decision/session/audit batch; failed batch releases its reservation.
- Media delivery quota is reserved after the R2 object is confirmed present and before the one-use playback session is consumed. A quota-blocked request does not consume its playback token.
- Counter rows retain only the latest UTC window for each partner/metric. This bounds counter-table growth.
- Quota-exceeded events are stored once per partner, metric and window in append-only partner_api_quota_alerts.

## Founder/super-admin endpoints

- POST /api/partner/admin/accounts/{partner_id}/quotas — set all four limits. Values must be whole numbers within validated safety ranges.
- GET /api/partner/admin/accounts/{partner_id}/quota-status — read effective default values, configured policy, current counters and up to 50 recent quota alerts.

Both endpoints require an authenticated founder/super-admin session and exact trusted NileSoniq Origin. Quota-policy updates and their audit record are committed in one D1 batch.

## Data isolation

New objects are limited to partner_api_quota_policies, partner_api_quota_counters and partner_api_quota_alerts.

The migration adds no changes to existing songs, artists, rights evidence, artist balances, PesaJet ledgers, withdrawals, payouts or settlements. It must remain staging-only until a separate production review and explicit owner approval.

## Validation boundary

Unit/integration tests exercise request throttling, daily playback limits, daily usage-event limits, media delivery limits, abuse alert creation, and founder quota configuration/status. Live staging smoke tests validate the deployed partner API and its existing rights/usage/royalty-dry-run flows. No production quota policy or production database migration is authorised by this work.

Per-partner quotas are an application-level safety layer. The existing Cloudflare edge rate limit remains a separate IP-based baseline. Independent penetration testing, operational alert delivery/ownership, retention policy, and production approval remain outstanding.
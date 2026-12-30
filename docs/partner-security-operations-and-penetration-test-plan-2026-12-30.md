# NileSoniq Partner API security operations and independent test plan

**Date:** 30 December 2026  
**Status:** Operational preparation only — staging remains the only approved partner environment.  
**Owner:** NileSoniq founder / designated security owner (must be formally assigned before production).

## 1. Current controls and monitoring boundary

The partner staging implementation currently has:

- Per-partner application quotas for authenticated requests, playback authorisations, usage-report events and successful media deliveries.
- A separate Cloudflare edge rate-limit rule for `/api/partner/*` at the production zone, using a shared source-IP counter.
- Append-only quota alert rows, inspectable through the founder/super-admin quota-status endpoint.
- Worker observability enabled in Wrangler with sampled logs/traces and query-string redaction.
- Atomic audit batches for the critical partner state transitions covered by the remediation work.

**Important limitation:** A stored quota alert is not the same as a delivered operational alert. No verified email, SMS, pager or ticket delivery integration is documented as configured for partner security events. Sampled Worker observability is also not a substitute for durable security-event monitoring. Until a delivery channel, recipient, on-call owner and acknowledgement process are configured and tested, alerts require an authorised administrator to inspect the quota-status endpoint and Cloudflare/GitHub operational dashboards.

## 2. Events to monitor

| Signal | What to look for | Initial response |
|---|---|---|
| Partner quota alerts | Repeated 429s or repeated alerts across windows | Identify partner, metric and UTC window; check for expected load or compromised credentials |
| Edge rate-limit activity | Bursts against `/api/partner/*` | Check source IP/colo patterns; do not assume a shared NAT represents one partner |
| Authentication failures | Sudden increase in 401/403 responses | Check credential status, scopes, expiry and partner status; revoke/rotate if compromise is suspected |
| Server errors | Sustained 5xx responses or D1/R2 failures | Check deployment health and Cloudflare logs; preserve request IDs, not bearer tokens |
| Playback delivery failures | Repeated token replay, missing media or quota blocks | Review session and delivery audit events; distinguish missing R2 objects from replay |
| Audit write failures | Any critical state transition that cannot commit its audit row | Treat as security-significant; verify the D1 batch and operation outcome before retrying |
| Rights denials | Sudden volume or unusual song/territory patterns | Review partner intent and rights state; never bypass fail-closed rights checks |
| Usage-report anomalies | Idempotency conflicts, unusual event volume or timestamp patterns | Hold for review; do not create artist credits or settlements automatically |

## 3. Incident response checklist

1. Record UTC time, affected partner ID, endpoint, status code, request ID and relevant audit/alert row IDs.
2. Do not copy bearer credentials, playback tokens, cookies, private evidence, or full request bodies into tickets or logs.
3. If a credential may be compromised, use the founder/super-admin credential revoke/rotate process; verify the old credential is rejected.
4. If abuse is ongoing, suspend the affected partner account or grant using the authorised administrative process. Preserve audit evidence.
5. Do not delete usage, rights or audit records to make an incident disappear.
6. Confirm the service is stable and the partner's access is restored only after the cause is understood.
7. Document impact, timeline, containment, evidence, corrective action and owner sign-off.

## 4. Independent penetration-test scope

A qualified independent tester should be engaged under a written scope and rules of engagement. Testing must target the isolated staging Worker and staging admin surface only:

- Authentication, credential scope separation, expiry, revocation and rotation.
- Object-level authorisation and partner-to-partner isolation.
- Founder/admin role boundaries and Origin/CSRF protections.
- Request-size, JSON depth/width, malformed UTF-8 and parser edge cases.
- Rate limits, quota races, retry handling and concurrent requests.
- Playback token replay, range requests, delivery quotas and R2 object failures.
- Usage idempotency, replay conflicts, timestamp/territory validation and abuse cases.
- Audit durability, failure injection and consistency after partial failures.
- CORS, cache behaviour, error disclosure, secret leakage and log redaction.
- Rights fail-closed behaviour for unapproved, revoked, disputed or incompletely evidenced songs.
- SSRF and URL/path handling wherever externally controlled values can influence fetches or storage access.

The tester must use synthetic staging identities, songs, rights evidence and partner credentials. No production data, production credentials, artist wallets, PesaJet transactions, settlements or real partner traffic may be accessed or modified. No denial-of-service or destructive test is authorised without a separately agreed limit and written approval.

Deliverables required:
- Test methodology, exact tested commit and environment.
- Reproducible findings with severity, impact and remediation.
- Evidence with secrets and personal data redacted.
- Retest results for every High/Critical finding.
- Explicit statement of what was not tested.

## 5. Release gates

Production remains **NO-GO** until all of the following are complete:

- Independent staging penetration test completed and High/Critical findings remediated and retested.
- Live edge 429 behaviour verified with a controlled, low-volume test.
- Operational alert destination configured; delivery, acknowledgement and escalation tested.
- A named security/on-call owner and incident contact process assigned.
- Retention and access rules for audit, quota and telemetry records approved.
- Partner playback-client compatibility tested against the one-response-per-token / one-range contract.
- Legal rights, partner agreements, commercial pricing, tax/accounting and onboarding gates approved separately.
- Production D1 backup/restore procedure and migration reviewed and restore-tested under a separately approved production-change plan.
- Final source/configuration review completed and owner gives explicit approval for each production change.

## 6. Explicit exclusions

This document does not enable production partner routes, bind production `PARTNER_DB`, apply partner migrations to production D1, issue production credentials, activate real partners, authorise AI training, create artist credits, or enable royalty settlements. It does not claim that an independent penetration test has been performed or that operational alerts are currently being delivered.

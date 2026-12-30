# NileSoniq Partner API Security Review
**Date:** 2026-12-30  
**Repository:** nilesoniq/NILE-SONIQ- (main)  
**Reviewed source:** worker.js, wrangler.toml, migrations/20261230_partner_platform_v1.sql  
**Review type:** Static source/configuration review. No production deployment, production database mutation, credential issuance, or live penetration test was performed.

## Executive decision

**NO-GO for production partner credentials or real partner traffic at this time.** The code has useful baseline controls—high-entropy bearer credentials, SHA-256 credential storage, scope checks, partner status checks, short-lived playback tokens, rights rechecks at media delivery, idempotency keys, and audit records—but important abuse controls and credential lifecycle operations are missing or incomplete.

This review is not a penetration test, legal review, or assurance that no other vulnerabilities exist.

## Findings

### 1. High — No application-level rate limiting or partner quotas
**Evidence:** Partner endpoints authenticate and authorize requests in partnerApiRoute, but there is no per-credential, per-partner, per-IP, or per-endpoint rate limiter. Catalogue search can perform multiple rights checks and D1 writes for each request. Rights checks and playback authorization also write decision/audit records.

**Risk:** A compromised partner key or abusive client could create excessive D1 reads/writes, audit volume, and media egress, degrade service, or create disproportionate cost. Scope checks do not prevent high-volume use.

**Required remediation before production:**
- Add Cloudflare rate limiting at the edge for partner API and playback routes, with distinct policies for search, rights checks, authorization, usage reports, and media delivery.
- Add per-partner quotas and usage ceilings in the application, with explicit 429 responses and Retry-After.
- Define operational limits and alert thresholds; do not invent commercial quotas before commercial approval.

### 2. High — No dedicated credential revoke/rotate endpoint
**Evidence:** The partner migration defines credential statuses including active, revoked, and expired. The reviewed Worker code creates credentials and authenticates only active credentials, but contains no partner-admin route that revokes or rotates a credential.

**Risk:** A leaked or compromised key cannot be promptly disabled through the reviewed API. Emergency revocation may require direct database intervention, increasing response time and operational error risk.

**Required remediation before production:**
- Add a founder/super-admin-only credential lifecycle endpoint to revoke a credential immediately and append an audit event.
- Add rotation that creates a replacement key, supports a short controlled overlap if approved, and then revokes the old key.
- Add expiry policy and last-used visibility; require expiry for production credentials.
- Never return an existing key after initial issuance. Store only a cryptographic hash, as the current design does.

### 3. High — Request bodies are parsed without a byte-size limit
**Evidence:** Partner route's local readBody calls request.json() directly. Usage reports are limited to 500 events after parsing, and individual measurement JSON is clipped only after the complete request body has already been parsed.

**Risk:** The event-count check does not protect memory/CPU from an extremely large JSON body or very large nested measurement objects. An authenticated partner—or unauthenticated traffic reaching the route—could consume Worker resources.

**Required remediation before production:**
- Enforce Content-Length when present and independently cap streamed request bytes before JSON parsing.
- Apply smaller endpoint-specific limits; validate object depth, string lengths, event fields, and measurement schema.
- Reject oversized requests with HTTP 413 and malformed content with HTTP 400/422.
- Add tests for missing/false Content-Length, chunked bodies, oversized JSON, and deeply nested JSON.

### 4. High — Playback tokens are reusable during their five-minute lifetime
**Evidence:** Playback authorization issues a five-minute token. The media route checks session status and expiry, but does not consume the token or enforce a byte/request ceiling. Multiple range requests and repeated full-file requests can use the same token while the session remains authorised.

**Risk:** A token can be replayed to retrieve the same recording repeatedly during its validity window. This may cause uncontrolled egress and make actual delivery difficult to reconcile against partner-reported usage.

**Required remediation before production:**
- Define whether a session is intended to support multiple range requests for one stream. Implement a server-side session policy that permits normal range playback but prevents unlimited replay.
- Add per-session and per-partner delivery limits, expiry, and abuse detection.
- Record delivery telemetry (session, byte ranges/bytes served, timestamps) without logging bearer tokens.
- Reconcile partner usage reports with delivery evidence where technically and contractually appropriate. Do not automatically equate a media request with a completed listen.

### 5. Medium — Playback token hash comparison is not constant-time
**Evidence:** The media route compares the computed SHA-256 token hash using ordinary string inequality.

**Risk:** A timing side-channel is theoretically possible. The token has high entropy, which makes practical exploitation harder, but the comparison should use a constant-time primitive.

**Required remediation:** Compare fixed-length SHA-256 digests using crypto.subtle.timingSafeEqual where supported by the configured Workers compatibility date, after validating both digest lengths. Verify against the installed target types/runtime before implementation.

### 6. Medium — Audit failures are fail-open
**Evidence:** The partner audit helper catches database errors, logs a console error, and allows the original operation to continue.

**Risk:** Sensitive actions such as credential issuance, account activation, grants, playback authorization, and usage acceptance may succeed without their corresponding durable audit event. Console logs are not an equivalent immutable audit trail.

**Required remediation:**
- For security-critical administrative changes and credential lifecycle actions, make the audit insert part of the same D1 batch/transaction as the state change where possible; fail the operation if the audit record cannot be committed.
- For high-volume read/search events, define a separate resilient telemetry policy and alert on audit write failures.
- Never log bearer credentials, playback tokens, full request bodies, or private rights evidence.

### 7. Medium — Cookie-authenticated partner admin actions lack an explicit CSRF/origin check
**Evidence:** Partner admin actions authenticate using the NileSoniq session cookie. The cookie is HttpOnly, Secure, SameSite=Lax, which is useful protection, but the admin route does not itself validate the request Origin or a CSRF token before state-changing POST operations.

**Risk:** Same-site sibling subdomains or other same-site contexts could potentially submit cross-origin form requests if any become untrusted or compromised. CORS response restrictions alone do not prevent a browser from sending a simple form POST.

**Required remediation:**
- Require an exact trusted Origin on browser cookie-authenticated state-changing admin requests, with a strict Referer fallback only if necessary.
- Add a synchronizer CSRF token or equivalent double-submit mechanism.
- Keep partner bearer-token endpoints separate from cookie-authenticated founder/admin endpoints.
- Test requests with missing, forged, and untrusted Origin headers.

### 8. Medium — CORS preflight omits headers required by the partner API
**Evidence:** Global CORS allows Content-Type, Authorization, Range, If-Range, while usage reporting requires Idempotency-Key and rights-check code optionally reads X-Request-ID.

**Risk:** Browser-based partner clients cannot reliably send these headers after preflight, even when they use a valid partner credential. This is an integration failure, not an authorization bypass.

**Required remediation:** Add only the required headers (including Idempotency-Key and X-Request-ID) to the partner API's narrowly scoped preflight policy. Avoid broadening CORS for unrelated application routes.

### 9. Low — Credential issuance has no explicit production expiry
**Evidence:** Credential creation does not set an expiry; the database allows expires_at to be NULL, and authentication treats NULL as non-expiring.

**Risk:** Production keys can remain active indefinitely unless manually revoked. This compounds the lack of a revocation endpoint.

**Required remediation:** Require a bounded expiry for production credentials, provide a documented renewal process, and alert before expiry.

### 10. Medium — Rights-check endpoint does not require the song to be approved
**Evidence:** The rights-check route loads a song by ID only. Playback authorization and catalogue search separately require approved/published song status.

**Risk:** A partner can receive an eligibility decision for a song that is not currently approved for public/partner catalogue exposure. This creates inconsistent API behavior and may reveal rights-clearance state for non-published catalogue records.

**Required remediation:** Apply the same approved/published gate to rights checks unless a deliberately separate private partner-review workflow is designed and authorized. Ensure usage reporting cannot accept decisions for songs that were ineligible for the intended use at the event time.

## Positive controls observed

- Partner credentials use high-entropy random UUID material and store SHA-256 hashes rather than plaintext keys.
- Partner credentials are checked for active status, expiry, partner status, environment, and endpoint scope.
- Playback uses a separate short-lived bearer token rather than the partner API key.
- Playback delivery rechecks current partner agreement, catalogue grant, song permission, master/composition evidence, and rightsholder evidence.
- Usage reports require an idempotency key and reject reuse with a different payload.
- Usage events must reference a rights decision; playback events must also reference a valid session.
- Royalty dry-run code is separated from artist wallets and settlements in the reviewed implementation.
- Error responses do not intentionally return credential values.

## Recommended remediation order

1. Add request-size/body limits and schema validation.
2. Add credential revoke/rotate/expiry lifecycle.
3. Add edge rate limits and partner quotas.
4. Add playback replay/egress controls and delivery telemetry.
5. Make critical audit writes durable/fail-closed.
6. Add CSRF/Origin protections to cookie-authenticated admin mutations.
7. Align rights-check publication eligibility.
8. Correct partner CORS preflight headers.
9. Use constant-time playback-token hash comparison.
10. Add automated negative/security tests for each control.

## Validation still required

Before any production approval:
- Unit/integration tests for each remediation, including adversarial inputs and concurrency.
- Cloudflare staging HTTP tests for limits, revocation, token replay, CSRF, and audit failure behavior.
- Independent penetration test of the staging API and admin surface.
- Review of Cloudflare edge rate-limit configuration and alerting.
- Confirm no production secrets or credentials are present in GitHub, logs, browser code, or test artifacts.
- Re-review the final commit and run all required repository checks.
- Obtain explicit owner approval before any production Worker binding, migration, route, credential, or partner activation change.

**Conclusion:** The existing staging success proves functional partner flows, not production security. Keep Partner API staging-only until the high findings are remediated and independently tested.

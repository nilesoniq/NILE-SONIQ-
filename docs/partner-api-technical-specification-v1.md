# NILESONIQ LTD
# Partner API Technical Specification
## Version 1.0 — Internal Technical Design

**Status:** Proposed technical specification for implementation planning. This document does not represent a live or publicly available API. Endpoint names and payloads below are proposed contracts and must be implemented, tested, versioned, and approved before partners receive access.

**Owner:** NileSoniq Ltd  
**Audience:** NileSoniq engineering, rights operations, finance, security, and approved integration partners.

---

## 1. Purpose

This specification describes a controlled API through which approved external platforms, including AI companies, may:

1. Search and identify eligible catalogue entries.
2. Retrieve approved song metadata.
3. Check whether a specific use is authorised.
4. Request licensed playback where the applicable rights and partner agreement permit it.
5. Submit usage reports for reconciliation and royalty accounting.

The API must never imply that all NileSoniq catalogue content is available for AI or other partner use. Access is limited by song-level rights, explicit permission category, partner contract, territory, term, and operational status.

## 2. Implementation status and source of truth

The endpoints in this document are proposed. They must not be represented as live routes until implementation and tests confirm that they exist.

The existing NileSoniq rights system includes separate records for artist agreements, song permissions, song rights, rightsholders, evidence, claims, upload history, and audit events. Existing rights API routes are used for artist and administrator workflows. The partner API must integrate with those records through a controlled service layer; it must not bypass them or expose internal evidence records.

The current catalogue and existing artist earnings/payment systems remain separate. Partner API development must not change existing artist balances, download accounting, withdrawal handling, PesaJet transactions, or historical ledger entries.

## 3. API base URL and versioning

Proposed production base path:

`https://www.nilesoniq.com/api/partner/v1`

A separate sandbox base URL must be configured before partner testing. The actual hostname, routing, and environment must be verified during implementation.

Use explicit versioning in the URL. Breaking changes require a new major version. Additive, backward-compatible fields may be introduced within the current version with documentation and partner notice.

All API traffic must use HTTPS. Requests and responses use UTF-8 JSON unless an endpoint explicitly returns an audio stream or another documented content type.

## 4. Partner identity and authentication

Each approved partner must receive a unique partner record and individually scoped credentials. Credentials must not be shared between unrelated partners or environments.

Recommended production authentication:
- OAuth 2.0 client credentials or signed service-to-service tokens.
- Short-lived access tokens.
- Partner-specific scopes and song/use-category restrictions.
- Credential rotation, expiry, and immediate revocation.
- Separate sandbox and production credentials.

Proposed scopes:
- `catalogue:search` — search approved metadata.
- `catalogue:read` — read metadata for eligible results.
- `rights:check` — check permission eligibility for a stated use.
- `playback:request` — request an authorised playback session.
- `usage:submit` — submit usage reports.
- `usage:read` — read the partner's own report status and reconciliation results, if enabled.

A partner must receive only the scopes required by its signed agreement. A valid token does not itself grant a song licence. Every request must also pass song-level and contract-level authorisation.

## 5. Catalogue identifiers and response fields

Every song should have a stable NileSoniq song identifier. Where available, the catalogue may also return ISRC and other standard identifiers. The API must not rely on a title-and-artist text match as the sole identity check.

Proposed public partner metadata:
- `song_id` — stable NileSoniq identifier.
- `title`
- `primary_artist`
- `featured_artists`, where approved for disclosure.
- `release_date`, where available.
- `duration_seconds`, where available and verified.
- `genre` and `language`, where available.
- `isrc`, where available and verified.
- `cover_art_url`, only where disclosure and delivery are authorised.
- `availability` — a limited partner-facing status, not an internal rights explanation.

Do not expose artist legal names, phone numbers, email addresses, IP addresses, device information, private evidence, internal reviewer notes, storage keys, or other confidential fields through ordinary catalogue responses.

Missing metadata must be omitted or returned as null according to the endpoint schema. Do not invent ISRCs, durations, languages, or ownership details.

## 6. Proposed endpoints

### 6.1 Search catalogue

**Method:** `GET /catalogue/search`

**Purpose:** Search catalogue entries that the authenticated partner is permitted to discover.

Proposed query parameters:
- `q` — search text.
- `artist` — optional artist filter.
- `genre` — optional genre filter.
- `language` — optional language filter.
- `limit` — page size, with a server-enforced maximum.
- `cursor` — opaque pagination cursor.

Example:

```http
GET /api/partner/v1/catalogue/search?q=sample&limit=20
Authorization: Bearer <access_token>
```

Example response:

```json
{
  "data": [
    {
      "song_id": "catalogue-song-id",
      "title": "Example Song",
      "primary_artist": "Example Artist",
      "isrc": null,
      "duration_seconds": null,
      "availability": "metadata_available"
    }
  ],
  "next_cursor": null
}
```

The example values are illustrative only. Search results must respect the partner's catalogue scope and must not disclose songs that the partner is not authorised to discover.

### 6.2 Retrieve song metadata

**Method:** `GET /catalogue/songs/{song_id}`

**Purpose:** Return approved metadata for one catalogue entry.

The response must apply the same partner and catalogue restrictions as search. It must not return private rights evidence or artist personal information.

### 6.3 Check rights and use eligibility

**Method:** `POST /rights/check`

**Purpose:** Determine whether a partner may proceed with a specific proposed use of a specific song.

Proposed request:

```json
{
  "song_id": "catalogue-song-id",
  "use_type": "ai_playback",
  "territory": "UG"
}
```

Allowed `use_type` values must be controlled and versioned:
- `streaming`
- `paid_download`
- `ai_playback`
- `ai_training`
- `ai_generation`
- `voice_likeness`

The last three categories must not be considered granted merely because the current song-permission table includes AI playback and AI training. AI generation and voice/likeness require separately designed consent and rights workflows before they can be offered.

Proposed response:

```json
{
  "song_id": "catalogue-song-id",
  "use_type": "ai_playback",
  "eligible": false,
  "decision": "not_authorised",
  "checked_at": "2026-01-01T00:00:00Z"
}
```

The response should reveal only the minimum necessary information. Do not disclose confidential evidence, the identity or contact information of other claimants, internal reviewer notes, or security-sensitive reasons.

Eligibility must be computed server-side using:
- Current permission status and permission category.
- Explicit artist/rightsholder consent and applicable agreement version.
- Approved song claim and rights evidence where required.
- Separate master and composition verification.
- Relevant rightsholder approvals and ownership restrictions.
- Territory, start date, expiry date, and revocation state.
- Partner contract scope, partner status, and requested use.
- Any dispute, takedown, restriction, or compliance block.

A rights check is a point-in-time eligibility result, not a perpetual licence or guarantee. The playback or delivery endpoint must re-check eligibility at the time of use.

### 6.4 Request licensed playback

**Method:** `POST /playback/sessions`

**Purpose:** Request a short-lived playback authorisation for a specific song and use category, where the partner's contract and song permissions allow it.

Proposed request:

```json
{
  "song_id": "catalogue-song-id",
  "use_type": "ai_playback",
  "territory": "UG",
  "client_request_id": "partner-generated-unique-id"
}
```

Proposed response:

```json
{
  "session_id": "opaque-session-id",
  "song_id": "catalogue-song-id",
  "use_type": "ai_playback",
  "status": "authorised",
  "expires_at": "2026-01-01T00:05:00Z",
  "playback_url": "short-lived-authorised-url"
}
```

The sample URL is illustrative and must not be used as a real endpoint. Actual delivery must use a secure, short-lived mechanism supported by the production media architecture.

Requirements:
- Re-check song-level and partner-level eligibility immediately before issuing access.
- Use short-lived, non-guessable playback authorisations.
- Bind sessions to the partner and permitted use.
- Apply territory and other contract restrictions where technically and lawfully possible.
- Prevent a session URL from becoming a general public download link.
- Log the authorisation and relevant playback events.
- Do not return an audio URL for a denied, expired, revoked, disputed, or unverified permission.
- Do not allow an AI playback session to be repurposed for model training or generation.

For AI training, generation, or voice/likeness use, a playback session must not be reused as authorisation. Those use cases require separate technical workflows and contract controls.

### 6.5 Submit usage events

**Method:** `POST /usage/events`

**Purpose:** Accept validated partner usage events for a licensed use.

Proposed request:

```json
{
  "report_id": "partner-report-2026-0001",
  "events": [
    {
      "event_id": "unique-partner-event-id",
      "song_id": "catalogue-song-id",
      "session_id": "opaque-session-id",
      "use_type": "ai_playback",
      "event_type": "play_completed",
      "occurred_at": "2026-01-01T00:00:00Z",
      "territory": "UG",
      "quantity": 1,
      "duration_seconds": 180
    }
  ]
}
```

The final event taxonomy and measurement rules must be defined per partner and use category. For example, a playback completion, qualified stream, model-training operation, or generation request may have different reporting definitions. The example above does not establish a billable event or royalty rate.

Proposed response:

```json
{
  "report_id": "partner-report-2026-0001",
  "status": "received",
  "accepted_events": 1,
  "rejected_events": 0
}
```

Requirements:
- Authenticate the partner and verify the `usage:submit` scope.
- Validate each event against partner contract scope and the relevant authorisation.
- Require stable partner-generated event IDs and enforce idempotency.
- Reject or quarantine malformed, duplicate, unauthorised, or out-of-period events.
- Preserve original received data and record subsequent corrections as separate auditable adjustments.
- Return per-event validation outcomes where needed.
- Do not treat receipt as final acceptance or confirmation of a payable royalty.

### 6.6 Read report status

**Method:** `GET /usage/reports/{report_id}`

**Purpose:** Allow a partner to inspect the processing status of its own report, subject to the partner's `usage:read` scope.

Potential statuses:
- `received`
- `processing`
- `accepted`
- `partially_accepted`
- `rejected`
- `reconciliation_required`
- `settled`

Only expose reports belonging to the authenticated partner.

## 7. Rights decision model

The partner API must use a deny-by-default model.

A use may be authorised only when every required condition passes. In particular:
- A missing permission is not consent.
- `not_granted`, `pending_verification`, `revoked`, or disputed rights do not authorise use.
- Master and composition rights must be assessed separately.
- All required rightsholders and evidence must pass the relevant verification process.
- A permission for one category cannot satisfy another category.
- Partner contract scope and song-level consent must both permit the requested use.

If the decision cannot be established reliably, return a non-authorising result. Do not guess or fall back to a less restrictive use category.

## 8. Usage reporting and royalty reconciliation

The partner API records usage; it does not by itself determine every commercial amount. The applicable partner agreement and commercial schedule must define:
- Billable event and measurement rules.
- Rate or revenue-share basis.
- Minimum guarantees, caps, and fees, if any.
- Currency and exchange-rate source/date.
- Territory treatment and applicable taxes.
- Rights-holder allocation and split treatment.
- Reporting deadlines, correction windows, and settlement dates.

NileSoniq must reconcile accepted usage to the relevant partner schedule and eligible song/rightsholder records. Partner statements must be traceable to accepted event batches and adjustments.

Do not apply the standard 75% artist / 20% NileSoniq / 5% PesaJet allocation to an external partner revenue stream unless the applicable approved schedule and accounting design expressly specify that treatment. Do not modify existing earnings or payment records as part of partner API ingestion.

## 9. Error response format

Use a consistent JSON error structure:

```json
{
  "error": {
    "code": "not_authorised",
    "message": "The requested use is not available.",
    "request_id": "opaque-request-id"
  }
}
```

Recommended HTTP status codes:
- `400` — invalid request or malformed input.
- `401` — missing, invalid, or expired authentication.
- `403` — partner or scope not authorised.
- `404` — resource not found or intentionally concealed.
- `409` — duplicate or conflicting request.
- `413` — request or report too large.
- `422` — structurally valid request that fails business validation.
- `429` — rate limit exceeded.
- `500` — unexpected server error.
- `503` — required service unavailable.

Do not expose stack traces, SQL errors, secret values, private storage references, or internal security details in partner-facing responses. Include an opaque request ID for support and audit correlation.

## 10. Security, privacy, and operational controls

The implementation must include:
- Server-side authentication and authorisation on every endpoint.
- Strict input validation and output field allowlists.
- Rate limits and abuse detection per partner and endpoint.
- Request IDs and structured security logs.
- Secret management and credential rotation.
- Protection against replay, duplicate events, and request tampering.
- Encryption in transit and appropriate protection at rest.
- Least-privilege database access and separation between partner-facing and administrative APIs.
- Monitoring, alerting, backups, and incident response.
- Data minimisation and documented retention periods.
- No exposure of private evidence documents or artist contact details.

Partner API routes must not reuse administrative endpoints or grant partners access to the internal rights review queue.

## 11. Audit and observability

Record, as appropriate:
- Partner identity and credential identifier (never the raw secret).
- Request ID and endpoint.
- Song ID and requested use category.
- Eligibility decision and policy/version reference.
- Playback session creation, expiry, and revocation.
- Usage report and event validation outcomes.
- Administrative changes to partner scope or access.
- Security incidents and access suspension.

Audit logs must be access-controlled and protected against unauthorised alteration. Avoid storing unnecessary end-user personal data.

## 12. Implementation phases

### Phase 1 — Read-only catalogue and eligibility
- Partner registry and authentication.
- Scoped catalogue search and metadata.
- Song-level rights eligibility checks.
- Deny-by-default tests and audit logging.

### Phase 2 — Licensed playback
- Short-lived playback sessions.
- Media delivery enforcement.
- Territory, expiry, revocation, and partner-scope checks.
- Playback event instrumentation.

### Phase 3 — Usage reporting and finance reconciliation
- Partner event ingestion.
- Idempotency and duplicate detection.
- Validation, reconciliation, statements, and adjustment records.
- Approved partner-specific commercial schedules.
- Finance sign-off before any payable settlement workflow.

### Phase 4 — Additional AI use categories
- Separate AI training workflow and controls.
- Separate AI generation workflow and controls.
- Separate voice/likeness consent and rights process.
- Additional legal and security review before each category is enabled.

Do not enable later phases merely because an earlier phase is complete.

## 13. Acceptance and testing checklist

Before production partner access:
- [ ] All routes are implemented and documented; no proposed route is represented as live prematurely.
- [ ] Partner credentials are scoped, expiring, rotatable, and revocable.
- [ ] Sandbox and production are separated.
- [ ] Search and metadata responses disclose only approved fields.
- [ ] Rights checks deny missing, pending, revoked, expired, disputed, and unverified permissions.
- [ ] Master and composition verification are tested independently.
- [ ] Partner contract restrictions are enforced on every request.
- [ ] Playback URLs are short-lived and cannot bypass eligibility checks.
- [ ] AI playback cannot be reused for training or generation.
- [ ] Usage submission is idempotent and supports corrections.
- [ ] Reports are isolated by partner.
- [ ] Usage reconciliation is traceable to the commercial schedule.
- [ ] Existing balances, ledgers, download flows, withdrawals, and PesaJet records remain unchanged.
- [ ] Security, privacy, load, and failure-mode tests pass.
- [ ] Rights, finance, security, and legal approvals are recorded.

## 14. Change control

Changes to endpoint behaviour, event definitions, permission categories, partner scopes, or royalty measurement must be versioned and reviewed by the relevant rights, technical, finance, and legal owners.

This specification is an internal design document. It does not grant any partner access, create a licence, prove song ownership, or establish a royalty rate.

**End of Partner API Technical Specification — Version 1.0**

# NileSoniQ AI — Initial API Contract

Status: design contract only. Routes below are proposed; they are not deployed.

Base path: `/api/ai/v1`

## Authentication

- Customer dashboard: secure, HttpOnly, SameSite session cookie; CSRF protection for state-changing browser requests.
- Developer API: `Authorization: Bearer nsq_live_...` key. Generate high-entropy keys, display once, store only a cryptographic hash, scope each key, support expiry and immediate revocation.
- Never accept customer identity, workspace ID, price, balance or role as trusted request-body values. Resolve them from the authenticated principal.

## Proposed endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/me` | Current customer and workspace |
| GET | `/plans` | Public package catalogue |
| GET | `/credits` | Available credits and ledger summary |
| POST | `/uploads` | Create a validated upload session |
| POST | `/analyses` | Queue an audio or artwork analysis |
| GET | `/analyses/{id}` | Job state and result |
| GET | `/reports/{id}` | Authorized report metadata/download |
| POST | `/payments` | Create a Uganda-first payment request |
| GET | `/payments/{id}` | Payment status |
| GET | `/api-keys` | List key metadata (never return key material) |
| POST | `/api-keys` | Create a scoped API key; return secret once |
| DELETE | `/api-keys/{id}` | Revoke a key |
| GET | `/usage` | Usage and metering summary |

## Analysis lifecycle

`created -> uploaded -> queued -> processing -> completed | failed | rejected`

- Validate media type by inspecting file content, not filename alone.
- Enforce file-size, duration, image-dimension and per-plan limits before processing.
- Use random object keys; keep R2 objects private.
- Use signed, short-lived upload/download URLs and bind them to the authenticated customer/job.
- Deduplicate submissions by idempotency key and content hash where appropriate.
- Charge credits only according to the published billing rule; reserve/release credits safely around failed jobs.
- Do not expose internal model endpoints, stack traces, storage paths or other customers' job IDs.

## Analysis result schema (proposed)

```json
{
  "schema_version": "nilesoniq-ai-result/1.0",
  "analysis_id": "opaque-id",
  "media_type": "audio",
  "status": "completed",
  "assessment": "human_created | ai_assisted | ai_generated | inconclusive",
  "score": null,
  "confidence": "low | medium | high",
  "model_version": "version-id",
  "limitations": ["An automated estimate, not proof of authorship."],
  "created_at": "ISO-8601 timestamp"
}
```

Scores and confidence remain nullable until the detector's real response contract and calibration are verified. Never fabricate a score or translate an unsupported detector label into a stronger claim.

## Payment invariants

- Prices and amounts are server-side configuration; clients cannot choose an amount to credit.
- Store provider reference, internal payment ID, customer/workspace, currency, amount, status and timestamps.
- Verify callback signature/authenticity and provider status before crediting.
- Enforce unique provider transaction IDs and idempotent callback processing.
- Write a balanced, append-only ledger entry in the same transaction as crediting.
- A browser success redirect never credits a wallet.
- Reconcile provider settlement reports; support reversals and refunds as explicit ledger entries.

## Privacy and training

- Customer uploads are private and excluded from training by default.
- Training consent is a separate opt-in record tied to the rights holder, media object/hash, purpose, timestamp and revocation state.
- Deletion and retention policy must cover originals, derived features, reports, temporary files and backups where technically possible.
- Workspace authorization is checked on every upload, analysis, report, payment and API-key operation.

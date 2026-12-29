# NILESONIQ LTD
# Partner Database Schema Specification
## Version 1.0 — Proposed D1 Data Model

**Status:** Design specification only. No database tables, indexes, triggers, migrations, or production data have been changed by creating this document. The schema must be reviewed against the live D1 database and existing Worker code before any migration is written or executed.

**Owner:** NileSoniq Ltd  
**Repository:** `nilesoniq/NILE-SONIQ-`  
**Scope:** External partner onboarding, licensed catalogue access, usage reporting, royalty calculation, statements, and settlement records.

---

## 1. Purpose and boundaries

This document translates the Partner API Technical Specification and Partner Royalty & Revenue Accounting Specification into a proposed relational data model.

The design is intended for Cloudflare D1 / SQLite and must be implemented in small, reviewable migrations.

The partner database domain must remain separate from:
- Existing artist earnings and balances.
- Existing streaming and paid-download records.
- Existing advertising revenue and artist advertising allocations.
- Existing withdrawal and payout records.
- PesaJet transactions, webhooks, merchant balance records, and fee handling.
- Existing song catalogue records and the established rights workflow.

The partner domain may reference existing catalogue and rights records. It must not duplicate or silently modify them.

## 2. Design rules

1. Use existing stable IDs for catalogue songs, artists, and rights records.
2. Do not copy song titles, artist ownership claims, master/composition verification, or permission status into partner tables as independent sources of truth.
3. Every partner request must be authorised by both partner scope and current song-level rights.
4. Every financial amount must retain its currency and calculation provenance.
5. Use integer amounts in the currency's smallest supported accounting unit; never use SQLite floating-point values for money.
6. Store percentage rates as integer basis points (10,000 basis points = 100%) or another explicitly documented integer scale.
7. Use UTC ISO-8601 timestamps in TEXT columns, consistently.
8. Use explicit foreign keys and deliberate deletion rules. Financial and audit records must not cascade-delete.
9. Preserve original reports and posted accounting entries. Corrections are new records, not destructive edits.
10. Apply least privilege to partner-facing queries. Partners must never query internal tables directly.
11. Add indexes for real access patterns and verify them with query plans.
12. Create migrations only after reviewing the live schema and naming conventions.

## 3. Relationship overview

The proposed relationships are:

- One partner has many credentials, agreements, commercial schedules, catalogue grants, report batches, and API audit events.
- One partner agreement may have multiple versioned commercial schedules.
- One schedule may have multiple rate rules and permitted use categories.
- One report batch belongs to one partner and contains many usage events.
- A usage event may reference a song and, where applicable, a playback session or rights decision.
- One partner and song may have many point-in-time rights decisions and short-lived playback sessions. Rights decisions are snapshots of an eligibility check, not grants of permission.
- One calculation run belongs to a partner, schedule, and reporting period.
- One calculation run has many royalty allocation lines and may have adjustment records.
- Statements summarise approved calculation results.
- Settlements record payment execution and reconciliation against approved statements.
- Existing `songs`, `artists`, `song_permissions`, `song_rights`, `song_rightsholders`, `rights_evidence`, and `rights_audit_events` remain the sources of catalogue and rights truth. A separate partner rights-decision table records what the partner API decided at a point in time; it does not replace or mutate those rights records.

## 4. Table 1 — partner_accounts

**Purpose:** Register each external legal entity or platform partner.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key; opaque generated ID |
| legal_name | TEXT | Yes | Registered legal entity name |
| display_name | TEXT | Yes | Partner-facing display name |
| registration_country | TEXT | No | ISO 3166-1 alpha-2 country code |
| registration_number | TEXT | No | Business registration reference; access restricted |
| website_url | TEXT | No | Validated HTTPS URL where available |
| primary_contact_name | TEXT | No | Restricted operational contact |
| primary_contact_email | TEXT | No | Restricted operational contact |
| status | TEXT | Yes | CHECK: pending, active, suspended, terminated |
| approved_by | TEXT | No | Internal user/admin identifier |
| approved_at | TEXT | No | UTC timestamp |
| suspension_reason | TEXT | No | Restricted internal reason |
| created_at | TEXT | Yes | UTC timestamp default |
| updated_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- Primary key on `id`.
- CHECK constraint on `status`.
- Index on `status`.
- Index on `legal_name`.
- Do not make legal name globally unique; distinct entities may have similar names.
- A partner must not become active until due diligence and approval are recorded.

## 5. Table 2 — partner_credentials

**Purpose:** Track credential metadata and lifecycle without storing raw API secrets.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id, ON DELETE RESTRICT |
| credential_label | TEXT | Yes | Human-readable label |
| credential_hash | TEXT | Yes | One-way hash or verifier; never raw secret |
| environment | TEXT | Yes | CHECK: sandbox, production |
| scopes_json | TEXT | Yes | Validated JSON array of granted scopes |
| status | TEXT | Yes | CHECK: active, revoked, expired |
| created_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | No | UTC timestamp |
| last_used_at | TEXT | No | UTC timestamp |
| revoked_at | TEXT | No | UTC timestamp |
| revoked_by | TEXT | No | Internal actor ID |
| key_version | TEXT | No | Credential/key format version |

Constraints and indexes:
- FK `partner_id` to `partner_accounts(id)`.
- Index on `partner_id, environment, status`.
- Unique index on `credential_hash`.
- Enforce scope checks in application code and, where feasible, JSON validation in SQLite.
- Never return `credential_hash` through partner or admin listing APIs.
- Credential creation should reveal the raw secret once only; it must not be stored in this table.

## 6. Table 3 — partner_agreements

**Purpose:** Record executed partner agreement identity and version references.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id, ON DELETE RESTRICT |
| agreement_version | TEXT | Yes | Version label |
| agreement_type | TEXT | Yes | CHECK: master_partner, service_addendum, other |
| document_reference | TEXT | Yes | Private document reference, not public URL |
| document_hash | TEXT | Yes | SHA-256 hex digest of executed document |
| signed_at | TEXT | Yes | UTC timestamp |
| effective_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | No | UTC timestamp |
| terminated_at | TEXT | No | UTC timestamp |
| status | TEXT | Yes | CHECK: draft, executed, expired, terminated, disputed |
| signed_by_partner | TEXT | Yes | Partner signatory name/role |
| accepted_by_nilesoniq | TEXT | Yes | Internal authorised signatory |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FK to `partner_accounts`.
- Unique `(partner_id, agreement_type, agreement_version)`.
- Index on `partner_id, status, effective_at`.
- Executed agreement rows must be immutable; amendments create new versioned records.
- Private document storage access must be controlled separately.

## 7. Table 4 — partner_commercial_schedules

**Purpose:** Versioned commercial terms attached to an executed partner agreement.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| agreement_id | TEXT | Yes | FK to partner_agreements.id |
| schedule_version | TEXT | Yes | Version label |
| pricing_model | TEXT | Yes | CHECK: per_event, revenue_share, fixed_fee, minimum_guarantee, hybrid |
| currency | TEXT | Yes | ISO 4217 currency code |
| effective_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | No | UTC timestamp |
| status | TEXT | Yes | CHECK: draft, approved, active, expired, superseded |
| gross_basis_definition | TEXT | No | Contract-defined calculation basis |
| deduction_rules_json | TEXT | Yes | Validated structured schedule terms |
| fx_rule_json | TEXT | No | Approved exchange-rate source/timing |
| rounding_rule | TEXT | Yes | Explicit rounding method identifier |
| reporting_frequency | TEXT | Yes | Contract-defined period |
| approved_by | TEXT | No | Finance/management approver |
| approved_at | TEXT | No | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FK to partner and agreement.
- Unique `(partner_id, schedule_version)`.
- Index on `partner_id, status, effective_at`.
- Enforce that agreement and schedule belong to the same partner.
- Only approved schedules may be activated.
- An active schedule must fall within its effective dates and be attached to an executed agreement.
- Schedule changes create a new version; do not overwrite historical terms.

## 8. Table 5 — partner_schedule_rules

**Purpose:** Store the specific rate, use category, measurement rule, and allocation formula components for a schedule.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| schedule_id | TEXT | Yes | FK to partner_commercial_schedules.id |
| use_type | TEXT | Yes | Controlled category |
| event_type | TEXT | No | Contract-defined billable event |
| rate_amount_minor | INTEGER | No | Integer rate in currency minor units |
| rate_basis | TEXT | No | CHECK: per_event, per_second, per_minute, per_unit |
| revenue_share_bps | INTEGER | No | 0–10000 basis points, if applicable |
| fixed_amount_minor | INTEGER | No | Fixed fee amount in currency minor units |
| minimum_amount_minor | INTEGER | No | Minimum guarantee, if applicable |
| maximum_amount_minor | INTEGER | No | Cap, if applicable |
| allocation_rule_json | TEXT | Yes | Approved master/composition/other pool rules |
| effective_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | No | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FK to schedule.
- CHECK percentages within 0–10000 basis points.
- CHECK monetary values are non-negative.
- Unique rule key must be decided after confirming whether a schedule may have multiple tiers for the same use and event.
- Validate that required fields match the schedule's `pricing_model`; do not accept ambiguous combinations.
- Do not insert default royalty rates. A missing rate means the schedule is incomplete and cannot be activated.

Initial supported use categories may include `ai_playback` and `ai_training`, plus other categories only when their consent and rights workflows exist. `ai_generation` and `voice_likeness` must remain unavailable until separately approved rights workflows and schema constraints are implemented. Do not silently extend the current `song_permissions` CHECK constraint.

## 9. Table 6 — partner_catalogue_grants

**Purpose:** Restrict which catalogue scope a partner may discover or request, independently of song-level rights.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| agreement_id | TEXT | Yes | FK to partner_agreements.id |
| scope_type | TEXT | Yes | CHECK: all_eligible, song, artist, approved_collection |
| song_id | TEXT | No | FK to songs.id, ON DELETE RESTRICT |
| artist_id | TEXT | No | FK to artists.id, ON DELETE RESTRICT |
| collection_reference | TEXT | No | Internal approved collection reference |
| use_type | TEXT | Yes | One explicitly allowed use category |
| territory | TEXT | Yes | ISO country code or documented territory code |
| starts_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | No | UTC timestamp |
| status | TEXT | Yes | CHECK: active, suspended, revoked, expired |
| approved_by | TEXT | Yes | Internal approver ID |
| approved_at | TEXT | Yes | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner and agreement; optional FKs to song and artist.
- CHECK that exactly the fields required by `scope_type` are populated.
- Index on `partner_id, use_type, status, starts_at`.
- Index on `song_id, use_type, status`.
- Index on `artist_id, use_type, status`.
- This table is not proof of artist consent or song rights. Every request must also pass the existing rights engine.

## 10. Table 7 — partner_playback_sessions

**Purpose:** Record short-lived playback authorisations issued to a partner.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Opaque primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| song_id | TEXT | Yes | FK to songs.id, ON DELETE RESTRICT |
| permission_type | TEXT | Yes | Controlled use category |
| rights_decision_reference | TEXT | Yes | Reference to the decision/audit record |
| territory | TEXT | Yes | Territory at authorisation |
| client_request_id | TEXT | Yes | Partner idempotency key |
| status | TEXT | Yes | CHECK: authorised, expired, revoked, denied |
| issued_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | Yes | UTC timestamp |
| revoked_at | TEXT | No | UTC timestamp |
| media_token_hash | TEXT | No | Hash/verifier for token, never raw token |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner and song.
- Unique `(partner_id, client_request_id)`.
- Index on `partner_id, song_id, status, expires_at`.
- Short expiry must be enforced in the application and delivery layer.
- Do not store a reusable public media URL.
- Playback sessions are authorisations, not proof that playback completed or a billable event occurred.

## 11. Table 8 — partner_rights_decisions

**Purpose:** Preserve a point-in-time record of each partner eligibility decision. This is distinct from `rights_audit_events`, which records changes to rights state; a partner may need an auditable record of an eligibility check even when no underlying rights record changed.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| song_id | TEXT | Yes | FK to songs.id, ON DELETE RESTRICT |
| use_type | TEXT | Yes | Controlled partner use category |
| territory | TEXT | Yes | Territory used in the decision |
| eligible | INTEGER | Yes | CHECK: 0 or 1 |
| decision_code | TEXT | Yes | Sanitised decision code |
| rights_snapshot_hash | TEXT | Yes | Hash of the rights inputs evaluated |
| checked_at | TEXT | Yes | UTC timestamp |
| valid_until | TEXT | No | Optional short validity window |
| request_id | TEXT | No | Opaque request correlation ID |

Constraints and indexes:
- FKs to partner and song.
- Index on `partner_id, song_id, use_type, checked_at`.
- The row is an audit snapshot only. It must never create, grant, or extend a `song_permissions` record.
- Playback and usage records may reference the decision used at the time of authorisation.
- A later revocation or rights change must still be checked at the time of playback/delivery.

## 12. Table 9 — partner_usage_report_batches

**Purpose:** Preserve each original partner usage report submission and its processing lifecycle.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| report_id | TEXT | Yes | Partner-provided report identifier |
| report_version | INTEGER | Yes | Positive version number |
| period_start | TEXT | Yes | UTC period start |
| period_end | TEXT | Yes | UTC period end |
| received_at | TEXT | Yes | UTC timestamp |
| payload_reference | TEXT | Yes | Private immutable raw payload reference |
| payload_hash | TEXT | Yes | SHA-256 hex digest |
| status | TEXT | Yes | CHECK: received, processing, accepted, partially_accepted, rejected, reconciliation_required |
| event_count | INTEGER | Yes | Non-negative count |
| accepted_count | INTEGER | Yes | Non-negative count |
| rejected_count | INTEGER | Yes | Non-negative count |
| correction_of_batch_id | TEXT | No | Self-FK to prior batch |
| processing_summary | TEXT | No | Sanitised processing summary |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FK to partner.
- Self-FK correction reference with ON DELETE RESTRICT.
- Unique `(partner_id, report_id, report_version)`.
- Index on `partner_id, period_start, period_end`.
- Preserve original batches; corrections create a new version or linked batch.
- Raw payload access must be private and retention-controlled.

## 13. Table 10 — partner_usage_events

**Purpose:** Store validated or rejected event-level usage records received from partners.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| report_batch_id | TEXT | Yes | FK to partner_usage_report_batches.id |
| partner_event_id | TEXT | Yes | Stable partner event ID |
| song_id | TEXT | Yes | FK to songs.id, ON DELETE RESTRICT |
| playback_session_id | TEXT | No | FK to partner_playback_sessions.id |
| use_type | TEXT | Yes | Controlled category |
| event_type | TEXT | Yes | Contract-defined event type |
| occurred_at | TEXT | Yes | UTC timestamp |
| territory | TEXT | No | Territory where reliably available |
| quantity | INTEGER | Yes | Non-negative integer |
| duration_seconds | INTEGER | No | Non-negative integer |
| measurement_json | TEXT | No | Validated contract-specific measurement fields |
| validation_status | TEXT | Yes | CHECK: pending, accepted, rejected, held |
| rejection_code | TEXT | No | Stable non-sensitive reason code |
| rights_decision_reference | TEXT | No | Rights decision/audit reference |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner, batch, song, and optional session.
- Unique `(partner_id, partner_event_id)` for global partner-event deduplication.
- Index on `report_batch_id, validation_status`.
- Index on `partner_id, song_id, use_type, occurred_at`.
- Validate that the batch belongs to the same partner as the event.
- Validate that the session, if present, belongs to the same partner and song.
- Rejected or held events remain preserved for audit.
- Do not treat report receipt as royalty acceptance.

## 14. Table 11 — partner_royalty_calculation_runs

**Purpose:** Store each calculation run and the exact inputs/version used.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| schedule_id | TEXT | Yes | FK to partner_commercial_schedules.id |
| period_start | TEXT | Yes | UTC period start |
| period_end | TEXT | Yes | UTC period end |
| calculation_version | TEXT | Yes | Formula/software version |
| run_type | TEXT | Yes | CHECK: dry_run, production |
| status | TEXT | Yes | CHECK: calculated, review_required, approved, rejected, posted |
| source_batch_ids_json | TEXT | Yes | Exact source batch IDs |
| currency | TEXT | Yes | ISO 4217 currency |
| fx_reference | TEXT | No | Approved FX source/rate reference |
| gross_amount_minor | INTEGER | Yes | Non-negative integer |
| deductions_amount_minor | INTEGER | Yes | Non-negative integer |
| net_amount_minor | INTEGER | Yes | Signed only if contract explicitly permits a negative adjustment; otherwise non-negative |
| calculation_inputs_hash | TEXT | Yes | Hash of canonical calculation inputs |
| calculated_at | TEXT | Yes | UTC timestamp |
| reviewed_by | TEXT | No | Finance reviewer |
| reviewed_at | TEXT | No | UTC timestamp |
| approved_by | TEXT | No | Authorised approver |
| approved_at | TEXT | No | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner and schedule.
- Index on `partner_id, period_start, period_end, status`.
- Enforce that schedule belongs to the same partner.
- Dry-run records must never create payable or settlement instructions.
- Approved calculation runs are immutable; corrections create a new run linked through a separately designed supersession/adjustment relationship.
- Formula version and input hash are mandatory for reproducibility.

## 15. Table 12 — partner_royalty_allocations

**Purpose:** Store the calculated allocation of a partner royalty pool to a verified rights holder.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| calculation_run_id | TEXT | Yes | FK to partner_royalty_calculation_runs.id |
| usage_event_id | TEXT | No | FK to partner_usage_events.id |
| song_id | TEXT | Yes | FK to songs.id |
| rights_category | TEXT | Yes | CHECK: master, composition, other_approved |
| rightsholder_record_id | TEXT | No | Reference to existing song_rightsholders.id |
| payee_reference | TEXT | No | Restricted internal payee/artist reference |
| ownership_bps | INTEGER | No | 0–10000 basis points |
| pool_amount_minor | INTEGER | Yes | Non-negative integer |
| gross_allocation_minor | INTEGER | Yes | Non-negative integer |
| deductions_minor | INTEGER | Yes | Non-negative integer |
| net_allocation_minor | INTEGER | Yes | Non-negative integer |
| currency | TEXT | Yes | ISO 4217 currency |
| allocation_status | TEXT | Yes | CHECK: calculated, approved, held, payable, settled, reversed |
| hold_reason_code | TEXT | No | Controlled reason code |
| rights_snapshot_reference | TEXT | Yes | Reference/hash to rights inputs used |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to calculation run, optional usage event, and song.
- Where a rightsholder record is provided, validate that it belongs to the same song.
- Index on `calculation_run_id, allocation_status`.
- Index on `payee_reference, allocation_status`.
- Index on `song_id, rights_category`.
- Do not allocate an unverified or disputed share to an assumed person.
- Do not cascade-delete allocation lines.
- Exact uniqueness depends on whether a calculation can produce multiple lines per song/rightsholder/event; determine during detailed implementation design.

## 16. Table 13 — partner_royalty_adjustments

**Purpose:** Record corrections, reversals, refunds, chargebacks, and approved manual adjustments without rewriting original calculation history.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| calculation_run_id | TEXT | Yes | FK to partner_royalty_calculation_runs.id |
| allocation_id | TEXT | No | FK to partner_royalty_allocations.id |
| adjustment_type | TEXT | Yes | Controlled type: correction, refund, chargeback, reversal, manual |
| amount_minor | INTEGER | Yes | Signed integer adjustment |
| currency | TEXT | Yes | ISO 4217 currency |
| reason_code | TEXT | Yes | Controlled reason |
| evidence_reference | TEXT | No | Supporting document/reference |
| created_by | TEXT | Yes | Internal actor ID |
| approved_by | TEXT | No | Separate approver where required |
| approved_at | TEXT | No | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner, calculation run, and optional allocation.
- Index on `partner_id, created_at`.
- Index on `calculation_run_id`.
- Signed amount is permitted only as an explicit adjustment; original royalty amounts remain unchanged.
- Manual adjustments require reason and approval.
- Append-only after posting.

## 17. Table 14 — partner_statements

**Purpose:** Store issued partner and rights-holder statement versions.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| calculation_run_id | TEXT | Yes | FK to partner_royalty_calculation_runs.id |
| statement_number | TEXT | Yes | Unique statement reference |
| statement_version | INTEGER | Yes | Positive version |
| statement_type | TEXT | Yes | CHECK: partner, rightsholder |
| payee_reference | TEXT | No | Required for rightsholder statement |
| currency | TEXT | Yes | ISO 4217 currency |
| total_gross_minor | INTEGER | Yes | Non-negative integer |
| total_deductions_minor | INTEGER | Yes | Non-negative integer |
| total_net_minor | INTEGER | Yes | Non-negative integer |
| document_reference | TEXT | No | Private generated statement reference |
| document_hash | TEXT | No | SHA-256 digest |
| status | TEXT | Yes | CHECK: draft, approved, issued, superseded, disputed |
| issued_at | TEXT | No | UTC timestamp |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner and calculation run.
- Unique `statement_number, statement_version`.
- Index on `partner_id, status, issued_at`.
- Rightsholder statements must expose only that payee's approved information.
- A revised statement creates a new version and preserves the old version.

## 18. Table 15 — partner_settlements

**Purpose:** Track approved partner payables and settlement reconciliation.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| statement_id | TEXT | Yes | FK to partner_statements.id |
| settlement_reference | TEXT | No | External payment reference |
| amount_minor | INTEGER | Yes | Non-negative integer |
| currency | TEXT | Yes | ISO 4217 currency |
| status | TEXT | Yes | CHECK: pending_approval, approved, processing, paid, failed, cancelled, reconciled |
| approved_by | TEXT | No | Authorised finance approver |
| approved_at | TEXT | No | UTC timestamp |
| paid_at | TEXT | No | UTC timestamp |
| reconciled_by | TEXT | No | Finance reconciler |
| reconciled_at | TEXT | No | UTC timestamp |
| failure_reason_code | TEXT | No | Non-sensitive reason |
| created_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FKs to partner and statement.
- Index on `partner_id, status, created_at`.
- Do not allow settlement above the approved statement balance without a separately approved adjustment.
- A failed payment does not erase the payable.
- Store provider references, not payment secrets.
- Partner settlement records must not be mixed with artist withdrawal or PesaJet payout tables.

## 19. Table 16 — partner_api_audit_events

**Purpose:** Audit partner access and significant partner-domain actions.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | No | FK to partner_accounts.id |
| credential_id | TEXT | No | FK to partner_credentials.id |
| request_id | TEXT | No | Opaque request correlation ID |
| event_type | TEXT | Yes | Controlled event type |
| endpoint | TEXT | No | API route template, not raw secret-bearing URL |
| song_id | TEXT | No | FK to songs.id |
| use_type | TEXT | No | Requested use category |
| decision | TEXT | No | Sanitised decision code |
| actor_type | TEXT | Yes | CHECK: partner, system, admin |
| actor_reference | TEXT | No | Internal or partner actor reference |
| event_details_json | TEXT | No | Sanitised structured details |
| occurred_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- Optional FKs to partner, credential, and song.
- Index on `partner_id, occurred_at`.
- Index on `request_id`.
- Append-only; no update/delete for ordinary application roles.
- Never store bearer tokens, raw API keys, passwords, or unnecessary end-user personal data.

## 20. Table 17 — partner_idempotency_keys

**Purpose:** Prevent duplicate processing of partner report submissions and other retryable operations.

Proposed columns:

| Column | SQLite type | Required | Rules / purpose |
|---|---|---:|---|
| id | TEXT | Yes | Primary key |
| partner_id | TEXT | Yes | FK to partner_accounts.id |
| operation_scope | TEXT | Yes | Endpoint/operation identifier |
| idempotency_key | TEXT | Yes | Partner-provided opaque key |
| request_hash | TEXT | Yes | Hash of canonical request |
| response_status | INTEGER | No | Original HTTP status |
| response_reference | TEXT | No | Internal result reference |
| status | TEXT | Yes | CHECK: processing, completed, failed |
| created_at | TEXT | Yes | UTC timestamp |
| expires_at | TEXT | Yes | UTC timestamp |

Constraints and indexes:
- FK to partner.
- Unique `(partner_id, operation_scope, idempotency_key)`.
- Index on `expires_at`.
- Reuse of the same key with a different request hash must return a conflict.
- Expiry cleanup must not remove keys still needed to protect financial/reporting deduplication.

## 20. Foreign-key and deletion policy

Recommended default:
- Use `ON DELETE RESTRICT` for partners, agreements, schedules, songs, artists, report batches, usage events, calculation runs, allocations, statements, and settlements.
- Do not cascade-delete financial, rights, or audit history.
- Disable or tightly restrict hard deletion of partner accounts once they have any agreements or financial activity.
- Use status changes and explicit revocation/termination events instead of deletion.
- Enable and verify SQLite foreign-key enforcement for every D1 connection/migration context where applicable.

Cross-table consistency that cannot be expressed by ordinary foreign keys must be enforced in the Worker service layer and covered by tests. Examples include ensuring an agreement, schedule, credential, session, report, and event all belong to the same partner.

## 21. Money and precision rules

- Store amounts as INTEGER minor units and always store the ISO currency code.
- Confirm each currency's minor-unit exponent in a maintained currency reference; do not assume all currencies use two decimal places.
- UGX amounts are ordinarily handled as whole shillings; do not multiply UGX by 100 without an explicit accounting reason.
- Use integer basis points for percentage calculations.
- Define deterministic rounding at schedule level.
- Avoid SQLite REAL for money, rates, ownership percentages, or exchange rates used in payable calculations.
- For exchange rates requiring precision, store a documented scaled integer representation or canonical decimal text plus the exact conversion implementation/version.
- Check for integer overflow and impose sensible maximum report and calculation limits.

## 22. Indexing and query-plan review

Before deployment, add and validate indexes for:
- Active partner credentials by partner and environment.
- Current partner agreements and schedules by effective date/status.
- Partner catalogue grants by partner, song, use type, and status.
- Active playback sessions by partner and expiry.
- Report batches by partner and reporting period.
- Usage event deduplication by partner event ID.
- Accepted usage events by partner, song, use type, and occurrence period.
- Calculation runs by partner and period.
- Allocation lines by calculation and payee.
- Statements and settlements by partner and status.
- Audit events by partner and timestamp.

Use `EXPLAIN QUERY PLAN` with representative production-shaped queries. Avoid adding duplicate indexes that do not improve a real access pattern.

## 23. Data validation and immutability

Use database CHECK constraints for simple invariants such as statuses, non-negative counts, valid basis-point ranges, and required fields.

Use application-level validation for:
- JSON schema and canonicalisation.
- Partner ownership consistency across related records.
- Schedule pricing-model completeness.
- Territory and date overlap rules.
- Rights engine decisions.
- Calculation formula and rounding.
- Role-based approvals and separation of duties.

Append-only or immutable records should include:
- Executed partner agreement versions.
- Received original report batches and source payload hashes.
- Accepted/rejected usage event history after finalisation.
- Approved calculation runs.
- Posted allocation and adjustment history.
- Issued statement versions.
- Settlement and audit events.

Corrections should be represented by linked versions, reversals, or adjustment entries. Do not rewrite the original record.

## 24. Migration and rollout sequence

No migration should be generated from this specification until the current D1 schema has been re-inspected and the proposed names, IDs, bindings, and constraints have been checked.

Recommended order:

1. Re-inspect existing tables, indexes, triggers, foreign keys, and Worker bindings.
2. Confirm partner identity, agreement, and credential requirements.
3. Create partner accounts and credentials in a new isolated migration.
4. Create agreement and commercial schedule tables.
5. Create catalogue grants and playback session tables.
6. Create report batches and usage event tables.
7. Create calculation runs, allocation lines, and adjustment tables.
8. Create statements and settlement tables.
9. Create audit and idempotency tables.
10. Add indexes and append-only triggers after query patterns are verified.
11. Run foreign-key checks and constraint tests.
12. Run synthetic test data in a non-production environment.
13. Run end-to-end dry-run calculations with no financial posting.
14. Obtain rights, finance, security, and management approvals before production activation.

Each migration must be independently reviewable and reversible where safe. For append-only financial records, rollback should normally disable the new feature or apply a forward corrective migration rather than delete historical data.

## 25. Required integrity tests

At minimum:
- A credential cannot belong to a nonexistent partner.
- A suspended or terminated partner cannot create a new session or submit a new report.
- A schedule cannot be activated without an executed agreement and required rate rules.
- A schedule cannot belong to a different partner from its agreement.
- A catalogue grant cannot exceed the partner agreement's use scope.
- A catalogue grant never substitutes for song-level consent.
- A playback session cannot be created for an ineligible song/use.
- A session cannot be used by a different partner or for a different song.
- Repeated report submissions and event IDs cannot create duplicate accepted usage.
- A usage event's batch and session must belong to the same partner.
- A calculation cannot include rejected or held usage as payable.
- An allocation cannot assign unverified ownership.
- Allocation shares cannot exceed the approved pool.
- A statement cannot exceed its approved calculation.
- A settlement cannot exceed its approved payable without an approved adjustment.
- Issued statements and posted financial records cannot be silently edited or deleted.
- Partner-facing queries cannot reveal another partner's data.
- Existing NileSoniq balances, earnings, withdrawals, and PesaJet records remain unchanged.

## 26. Items requiring schema review before implementation

The following must be resolved before creating SQL migrations:
- Exact existing primary-key types and ID conventions for songs, artists, and rights tables.
- Exact admin/user identity references for approvers and audit actors.
- Whether a separate partner legal/contact profile or document store already exists.
- Whether partner agreement documents will use the existing private evidence storage infrastructure or a separate private bucket.
- Final supported use-category list and the future schema for AI generation and voice/likeness permissions.
- Whether one report can contain multiple currencies or schedule versions.
- Whether royalty allocations are event-level, song-period-level, or both for each pricing model.
- Exact treatment of minimum guarantees, advances, recoupment, reserves, and suspense.
- Required statement and settlement relationships for partial payments.
- D1 SQLite feature support and migration conventions in the deployed environment.

## 27. Explicit exclusions

This specification does not:
- Create any of the proposed tables.
- Authorise any partner or song for AI use.
- Set external partner royalty rates.
- Confirm any partner API endpoint is live.
- Create artist payable balances or execute payments.
- Change the existing rights tables or rights API.
- Change existing song, artist, earnings, download, advertising, withdrawal, or PesaJet records.
- Approve legal agreements or replace professional legal/accounting review.

**End of Partner Database Schema Specification — Version 1.0**

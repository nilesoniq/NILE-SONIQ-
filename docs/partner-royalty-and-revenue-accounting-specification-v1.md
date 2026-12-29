# NILESONIQ LTD
# Partner Royalty & Revenue Accounting Specification
## Version 1.0 — Internal Financial and Technical Design

**Status:** Proposed internal accounting design. This document is not a partner contract, artist payment promise, tax opinion, or confirmation that partner royalty accounting is implemented. Rates and commercial terms must be approved in a partner-specific schedule before any payable calculation or settlement is activated.

**Owner:** NileSoniq Ltd  
**Audience:** Finance, rights operations, engineering, management, and approved external-platform integration partners.

---

## 1. Purpose

This specification defines how NileSoniq should record, validate, calculate, reconcile, approve, and report revenue arising from external AI companies and other platform partners.

It is designed to ensure that:
- Every amount can be traced to a partner agreement, usage report, accepted event, song, permission, and entitled rightsholder.
- Only valid, authorised, reportable use can create a royalty obligation.
- Master recording and composition entitlements are handled separately.
- Partner-specific commercial terms determine the calculation.
- Artist statements are understandable and auditable.
- Existing NileSoniq earnings, download, advertising, withdrawal, and PesaJet records remain protected.

This is a design for a future accounting capability. It must not be treated as a live payment workflow.

## 2. Non-negotiable accounting principles

1. **No usage, no assumed royalty.** A royalty must be based on the event or revenue basis defined in the applicable signed partner schedule.
2. **No valid rights, no allocation.** Revenue cannot be attributed to an artist or rightsholder solely because a song was uploaded or appears in the catalogue.
3. **No invented rates.** Each partner's rates, revenue share, minimum guarantee, fee, and deductions must be documented and approved.
4. **Song-level traceability.** Calculations must be traceable to the song and relevant permissions.
5. **Separate rights interests.** Master and composition income must be allocated according to the applicable rights and contract terms, without assuming the same owner or split.
6. **Immutable financial history.** Corrections must be recorded as adjustments or reversals, not by silently rewriting posted financial history.
7. **Separation of duties.** Usage validation, rights approval, calculation, and payment approval should be appropriately separated.
8. **No automatic payout before approval.** Early versions should run in dry-run mode until finance and management approve the calculation and reconciliation process.

## 3. Commercial schedule required for every partner

Before processing payable partner usage, NileSoniq must have an approved commercial schedule linked to the partner agreement.

The schedule must specify:
- Partner legal identity and agreement identifier/version.
- Covered services, catalogue scope, territories, and term.
- Licensed use categories: for example AI playback or AI training.
- Billable event definitions and measurement rules.
- Pricing model: per event, per second/minute, fixed fee, revenue share, minimum guarantee, or a documented combination.
- Gross revenue basis and any permitted deductions.
- Rates, tiers, caps, floors, minimums, and effective dates.
- Currency and foreign-exchange conversion method.
- Taxes, withholding, bank charges, and other permitted deductions.
- Allocation methodology for master, composition, performers, publishers, labels, producers, and other entitled parties, as applicable.
- Reporting frequency, payment schedule, statement format, correction window, and dispute process.
- Treatment of refunds, chargebacks, late reports, free/promotional use, and uncollectible amounts.
- Audit rights and supporting documentation.

A partner must not be assigned a default rate merely because another partner has agreed to one. Any schedule amendment must be versioned, approved, and applied only to the relevant effective period.

## 4. Revenue and usage models

The system must support more than one commercial model, but each partner schedule must select and define the model it uses.

### 4.1 Usage-based fees

A fixed amount may be payable for a defined billable event or unit, such as a qualified playback or other specifically defined operation. The schedule must define what counts, what is excluded, and how duplicate or failed events are handled.

### 4.2 Revenue share

A defined percentage of a specified revenue pool may be payable. The schedule must define the revenue source, gross or net basis, allowable deductions, reporting evidence, and allocation period.

### 4.3 Fixed licence fee or minimum guarantee

A partner may pay a fixed fee or minimum guarantee for a defined licence period or scope. The schedule must state whether the amount is recoupable against usage royalties, how it is allocated, and how any unrecouped amount is treated at expiry or termination.

### 4.4 Hybrid arrangements

A schedule may combine fixed fees, minimum guarantees, and usage-based or revenue-share components. The calculation order and any offsets must be explicit and tested to avoid double counting.

### 4.5 Different AI use categories

AI playback, AI training, AI generation, and voice/likeness use are distinct commercial and rights categories. They must have separate eligibility and reporting classifications. A rate for AI playback must not be reused for AI training or another category unless the partner schedule expressly says so and the underlying permissions permit it.

## 5. Financial calculation model

For each reporting period, the accounting service should calculate the following in a controlled sequence:

1. Receive partner report or other agreed revenue statement.
2. Validate the partner, agreement, schedule version, reporting period, currency, and source.
3. Validate each usage event against partner scope and the relevant song-level permission at the time of use.
4. Deduplicate events and classify accepted, rejected, or held events.
5. Apply the commercial schedule's billable event or revenue formula.
6. Calculate the partner amount payable for the period.
7. Determine the applicable rights-holder pools and allocate the amount using verified ownership and the schedule's allocation rules.
8. Apply only expressly permitted deductions, taxes, fees, reserves, and adjustments.
9. Produce a draft statement and reconciliation report.
10. Obtain required finance and management approvals.
11. Post approved accounting entries to the dedicated partner accounting ledger.
12. Create payable obligations and settlement instructions only after all release conditions pass.

The order and formula must be partner-specific where the contract requires it. The system must retain the inputs, formula version, rate version, rounding method, and output for every calculation.

## 6. Rights-holder allocation

### 6.1 Separate master and composition pools

Where a partner payment relates to both a sound recording and a musical composition, the commercial schedule and applicable rights framework must define how the payment is divided between those rights.

The system must not assume:
- The recording owner also owns the composition.
- The lead artist owns 100% of either right.
- A producer, featured artist, label, publisher, or co-writer has no entitlement.
- A single artist percentage can be copied to every rights category.

Where the contract or legal basis requires separate master and composition accounting, create separate pools and calculate each independently.

### 6.2 Ownership shares

Ownership percentages must be supported by reviewed rights records or other approved evidence. The system must validate that the applicable shares total 100% within each allocation pool, or apply a documented contract-approved treatment for any unallocated share.

Do not silently redistribute an unknown or disputed share among the other participants. Hold the affected allocation for review.

### 6.3 Unverified or disputed interests

If a song's relevant ownership is incomplete, disputed, or unverified:
- Do not allocate the affected share to an assumed owner.
- Place the affected amount in a controlled suspense or held-payable category, if permitted by the contract and applicable law.
- Record the reason, evidence references, amount, and review owner.
- Continue to preserve the full calculation and usage history.
- Release the held amount only after authorised resolution.

A suspense balance is not platform income and must not be treated as available operating cash.

## 7. Existing NileSoniq artist allocation rule

NileSoniq's existing standard artist earnings rule is:
- 75% artist available share.
- 20% NileSoniq platform commission.
- 5% PesaJet allocation.

These percentages are calculated on the applicable gross artist earnings basis under the existing rule. For example, on UGX 10,000 of qualifying gross artist earnings, UGX 7,500 is the artist share, UGX 2,000 is the platform commission, and UGX 500 is the PesaJet allocation.

**This existing rule must not automatically be applied to external partner licence revenue.** A partner-specific schedule and approved accounting design must expressly establish whether and how it applies. External partner revenue may involve multiple master and composition rightsholders, publishers, labels, performers, or other contractual participants. Their entitlements cannot be replaced by a default split.

The 5% PesaJet allocation is an existing NileSoniq accounting rule; it is not a declaration that PesaJet is the tax authority or that the amount is a statutory tax. Any statutory tax or withholding must be identified and handled separately under applicable law and approved accounting advice.

## 8. Currency, foreign exchange, and rounding

For every partner statement, record:
- Original transaction/reporting currency.
- Original amount and unit precision.
- Settlement currency.
- Exchange-rate source and rate date/time, as specified in the schedule.
- Applied exchange rate and converted amount.
- Rounding method and precision.
- Any bank, payment-provider, or conversion charges and who bears them.

Do not use an undocumented or manually guessed exchange rate. Preserve the original currency amount so the conversion can be reproduced. Apply rounding at the stage specified in the partner schedule and accounting policy; do not round each event if the agreed method requires period-level aggregation.

## 9. Taxes, deductions, refunds, and adjustments

Taxes and withholding must be classified separately from platform fees and rights-holder royalties. NileSoniq must obtain qualified accounting/tax advice for relevant jurisdictions and partner structures.

Only deductions expressly permitted by the signed partner schedule and applicable law may reduce the royalty calculation base. Each deduction must have a type, amount, currency, source, period, and supporting reference.

Refunds, chargebacks, reversals, and partner corrections must be recorded as separate adjustment entries linked to the original report, event, or settlement. Do not delete the original accepted event or posted entry.

If a partner sends a corrected report:
- Preserve the original report.
- Store the corrected report as a new version.
- Identify additions, removals, and changed values.
- Recalculate the affected period through adjustment entries.
- Record approval and notify affected parties where required.

## 10. Dedicated accounting records

The implementation should use a separate partner accounting domain. Proposed logical records include:

### 10.1 Partner commercial schedules
Store partner, agreement, schedule version, use category, territory, effective dates, pricing model, rates, currency, deduction rules, allocation rules, approval status, and supporting document reference.

### 10.2 Usage report batches
Store partner, report ID, period, received timestamp, original file or payload reference, checksum, processing status, accepted/rejected counts, correction relationship, and validation summary.

### 10.3 Usage events
Store stable partner event ID, partner, song ID, session or authorisation reference, use category, event type, occurrence time, territory, measurement fields, validation status, and source report reference.

### 10.4 Royalty calculation runs
Store reporting period, partner, schedule version, calculation version, source report batches, eligible events, formula inputs, currency/FX details, totals, run status, and approver references.

### 10.5 Allocation lines
Store calculation run, song, rights category, rightsholder reference, ownership share, gross pool, deductions, allocated amount, currency, verification state, and any hold reason.

### 10.6 Adjustments
Store original calculation or allocation reference, adjustment type, amount, reason, evidence/reference, created by, approval status, and timestamp.

### 10.7 Statements and settlements
Store statement version, partner and payee references, period, approved payable amount, currency, payment status, settlement reference, payment date, and reconciliation outcome.

These are logical data groups, not a final database schema. Physical tables, keys, constraints, indexes, and migrations must be designed separately after reviewing existing database conventions. Do not create or migrate tables solely from this document without a reviewed schema plan.

## 11. Dedicated ledger and separation from existing financial systems

Partner royalty accounting must use a dedicated, auditable ledger or accounting sub-ledger. It must not write directly into existing NileSoniq artist earnings or payment tables until a separately reviewed integration has been approved.

In particular, partner accounting must not:
- Rewrite existing artist balances.
- Recalculate historic streaming or download earnings.
- Alter paid-download transactions or download counts.
- Change existing advertising revenue allocations.
- Modify withdrawal requests or payout history.
- Change PesaJet webhook records, merchant balances, or transaction allocations.
- Reuse existing ledger entries for unrelated partner licence income.

If a future approved process transfers an amount from the partner accounting domain into an artist's withdrawable balance, it must create a traceable, idempotent transfer entry with the source calculation, allocation line, approval, and settlement references. It must never overwrite a balance without a corresponding ledger transaction.

## 12. Statements and reporting

### 12.1 Partner statement

A partner statement should include:
- Partner and agreement/schedule version.
- Reporting period and statement version.
- Submitted, accepted, rejected, and held usage totals.
- Billable quantities and applicable rates/formulas.
- Gross amount, permitted deductions, adjustments, and net amount due.
- Currency and conversion details.
- Disputed items and correction deadlines.
- Settlement status and reference when paid.

### 12.2 Artist/rightsholder statement

Where contractually and legally appropriate, a rights-holder statement should include:
- Song and rights category.
- Reporting period and partner/service category, subject to confidentiality limits.
- Accepted usage or allocation basis.
- Applicable pool and ownership percentage.
- Gross allocated amount.
- Each deduction or adjustment.
- Net payable or held amount.
- Currency, exchange-rate treatment, and payment status.

Statements must not disclose another rightsholder's private contact details, confidential partner terms, or personal data beyond what is necessary.

## 13. Reconciliation and approval controls

Each period must reconcile:
- Partner-reported usage to accepted event records.
- Accepted event records to eligible song permissions.
- Calculated partner fees or revenue shares to the commercial schedule.
- Rights-holder allocations to verified ownership records.
- Gross amounts, deductions, holds, and adjustments to the accounting ledger.
- Approved payables to settlement and bank/payment-provider evidence.

Differences must be classified, investigated, and resolved or held. Do not force a reconciliation by changing source data.

Recommended approval sequence:
1. Technical validation of report ingestion and deduplication.
2. Rights validation of song/use eligibility and allocation inputs.
3. Finance review of rates, calculations, FX, deductions, and reconciliation.
4. Management approval of material or exceptional adjustments and release.
5. Payment execution by an authorised finance operator.
6. Independent settlement reconciliation.

The same individual should not control every step where separation of duties is practicable.

## 14. Suspense, reserves, and unclaimed amounts

Any reserve, minimum guarantee treatment, unallocated share, disputed amount, or unclaimed payable must be defined by contract and reviewed by finance/legal advisers.

Held funds must:
- Be recorded separately from platform revenue.
- Identify the beneficiary or reason they are held, where known.
- Include the amount, currency, originating calculation, and review date.
- Be released, adjusted, or otherwise handled only through an authorised and documented decision.
- Never be silently absorbed into NileSoniq commission.

## 15. Security, audit, and retention

Financial and rights records must be access-controlled by role. Raw partner credentials must never be stored in accounting records. Sensitive evidence and personal data must not be copied into partner statements.

Maintain audit trails for:
- Commercial schedule creation and approval.
- Report ingestion and corrections.
- Usage validation and eligibility decisions.
- Calculation runs and formula versions.
- Allocation changes and holds.
- Adjustments, approvals, and settlements.
- Manual overrides and exceptional decisions.

Audit history should be protected from unauthorised alteration. Retention periods must be established with legal and accounting advice and applied consistently.

## 16. Dry-run and release requirements

The first implementation must run in **dry-run mode**:
- Ingest reports into an isolated partner accounting environment.
- Validate events and calculate illustrative allocations.
- Do not create artist withdrawable balances.
- Do not issue partner or artist payments.
- Do not change any existing financial table or ledger.
- Produce reconciliation reports for manual review.
- Compare results against independently calculated test cases.

Production settlement must remain disabled until:
- Legal has reviewed partner and rights-holder terms.
- Finance has approved commercial schedules and accounting treatment.
- Rights operations has verified the allocation data.
- Engineering has passed idempotency, security, recovery, and audit tests.
- Management has explicitly approved activation.
- A controlled reconciliation and rollback plan exists.

## 17. Test scenarios

At minimum, test:
- One partner, one song, one verified master owner.
- Separate master and composition owners.
- Multiple co-writers or rightsholders with verified shares.
- Shares that do not total 100%.
- Missing, pending, expired, revoked, or disputed permission.
- A partner event outside territory or licence term.
- Duplicate event IDs and repeated report submissions.
- Late and corrected usage reports.
- Refunds, chargebacks, and negative adjustments.
- Different currencies and documented FX rates.
- Minimum guarantee and usage-fee combinations.
- A partner schedule version changing mid-period.
- A song becoming blocked after a prior authorised event.
- Suspense allocation and later release.
- Failed settlement and subsequent reconciliation.
- Confirmation that existing balances, earnings, withdrawals, and PesaJet records remain unchanged.

## 18. Decisions still requiring approval

This specification deliberately does not invent:
- Any external partner royalty rate or revenue share.
- Any default split between master and composition.
- Any default co-writer, producer, label, publisher, or performer percentage.
- Any partner minimum guarantee, cap, or reserve.
- Any tax or withholding rate.
- Any exchange-rate provider or conversion timing.
- Any settlement currency or payment timetable.
- Any automatic transfer from partner royalties to existing artist balances.

Those decisions require a signed partner schedule, verified rights data, finance approval, and appropriate legal/accounting review.

**End of Partner Royalty & Revenue Accounting Specification — Version 1.0**

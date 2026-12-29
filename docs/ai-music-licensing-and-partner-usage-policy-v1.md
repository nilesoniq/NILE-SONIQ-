# NILESONIQ LTD
# AI Music Licensing & Partner Usage Policy
## Internal Operational Policy — Version 1.0
**Status:** Internal operational policy for product and partner-readiness planning. This document is not a public licence, partner contract, or legal opinion. Legal review and a separately approved commercial schedule are required before external use.

**Owner:** NileSoniq Ltd  
**Applies to:** NileSoniq staff, administrators, rights reviewers, technical operators, and any future approved AI or platform partner.

---

## 1. Purpose

This policy establishes the operational rules NileSoniq will use when evaluating, authorising, delivering, monitoring, and reporting music uses by AI companies and other external platforms.

NileSoniq's catalogue is not automatically available for AI use because a song has been uploaded, streamed, downloaded, or is listed on the platform. Each proposed use must be supported by the required rights, evidence, permissions, and a valid partner authorisation.

The policy is intended to support a future partner service for song search and identification, licensed playback, usage reporting, and royalty accounting.

## 2. Core principles

1. **No blanket AI permission.** Permission is specific to an individual song and a defined use.
2. **No implied consent.** Uploading a song, accepting ordinary website terms, or granting ordinary distribution rights does not by itself grant AI playback, AI training, AI generation, or voice/likeness rights.
3. **Rights must be verified.** Master recording rights and musical composition rights must be assessed separately.
4. **No use while rights are uncertain.** Songs with missing, disputed, incomplete, or unverified rights are excluded from the relevant licensed use.
5. **Permission is limited.** A partner may use only the songs, purposes, territories, duration, and technical methods stated in its approved licence.
6. **Traceability.** Authorisations, partner requests, usage events, reports, revocations, and settlements must be auditable.
7. **Financial separation.** Partner licensing accounting must not silently alter existing artist balances, download earnings, withdrawal records, or PesaJet transactions.

## 3. Defined use categories

Each category requires its own explicit permission. Granting one category does not grant another.

### 3.1 AI playback

Use of an authorised recording or musical work as audio played or streamed to an end user through an AI product or AI-enabled service. The permission must define whether full-track playback, previews, excerpts, or other playback formats are allowed.

### 3.2 AI training

Use of audio, stems, lyrics, metadata, embeddings, or other song-related material to train, fine-tune, evaluate, or improve an AI model. The licence must specify exactly which materials and activities are covered. AI playback permission does not grant training permission.

### 3.3 AI generation and transformation

Use of a song, recording, composition, stem, or other protected material to generate, adapt, remix, imitate, transform, or create new audio or musical outputs. This requires a separate permission and a specific description of the permitted generation methods and outputs. It is not included in AI training or playback permission.

### 3.4 Voice, performer identity, and likeness

Cloning, synthesising, imitating, or generating a recognisable performer's voice, name, image, likeness, or persona requires a separate, specific authorisation from the relevant person or authorised rights holder, as applicable. A song-level music permission alone is not sufficient. No partner may assume that master or composition ownership grants performer identity rights.

### 3.5 Search, identification, and metadata

A partner may search or identify catalogue entries and receive approved metadata only within the access scope stated in its agreement. Access to metadata does not grant access to audio or permission to use a song for any AI purpose.

## 4. Song-level eligibility and rights checks

Before a song is made available for a licensed partner use, NileSoniq must confirm, as applicable:

- The song and recording are identified correctly in the catalogue.
- The artist or claimant is linked to the correct artist account and song.
- The required distribution agreement or other applicable authority is recorded.
- The requested permission was explicitly selected for that song and is current.
- The master recording owner and composition owner(s) are separately identified.
- Relevant ownership shares and third-party interests have been disclosed and reviewed.
- Supporting evidence has been submitted and approved by an authorised reviewer.
- The permission's territory, start date, expiry date, and any restrictions are known.
- Any required performer, producer, publisher, label, featured-artist, or other third-party consent has been obtained.
- No unresolved dispute, restriction, revocation, or takedown blocks the proposed use.

A song must not be marked cleared merely because an artist uploaded it or an administrator entered it into the catalogue. Verbal permission must be recorded as verbal evidence and must not be treated as a signed agreement or as AI consent.

Where rights are incomplete or unclear, the song must remain unavailable for the affected partner use until the issue is resolved. A verified master right does not automatically verify composition rights, and vice versa.

## 5. Partner approval and onboarding

A prospective partner must pass NileSoniq's onboarding and due-diligence process before receiving production access. The process should include:

- Verified legal entity name, registration and business contact details.
- Named authorised representatives and operational/security contacts.
- Description of the product, intended audience, and proposed use cases.
- Requested use categories and the technical materials required.
- Proposed territories, term, expected volume, and distribution channels.
- Security, privacy, retention, deletion, and incident-response practices.
- Subcontractors and any other parties that may receive catalogue data or content.
- Ability to provide complete, timely, song-level usage reports.
- Agreement to applicable licence terms, commercial schedule, audit rights, and restrictions.

Approval must be documented. A test or sandbox account must not be treated as production licensing approval. Production access requires an executed partner agreement and an approved commercial schedule.

## 6. Partner licence scope

Each partner agreement or schedule must state, at minimum:

- The partner's legal identity and authorised service.
- The exact use categories permitted.
- The specific catalogue entries or eligibility method covered.
- Permitted audio, metadata, and other material types.
- Territory and effective dates.
- Usage limits, format restrictions, and any user or service restrictions.
- Whether caching or temporary copies are allowed and how they must be controlled.
- Reporting fields, frequency, delivery format, and correction process.
- Royalty and fee calculation method, currency, payment dates, taxes, and settlement process.
- Security, confidentiality, privacy, retention, and deletion obligations.
- Audit and record-retention requirements.
- Suspension, termination, revocation, takedown, and dispute procedures.

A partner must not exceed the scope of its licence. No onward sublicensing, resale, redistribution, or transfer of rights is allowed unless NileSoniq expressly authorises it in writing and the underlying rights permit it.

## 7. API and technical access controls

When partner APIs are introduced, access should be protected through controls appropriate to the risk, including:

- Individually assigned partner credentials and scoped API keys or equivalent authentication.
- Least-privilege access by partner, use category, and catalogue eligibility.
- Encrypted transport and protected secret storage.
- Key rotation, expiry, revocation, and emergency suspension.
- Rate limits, request validation, abuse monitoring, and access logs.
- Separation of sandbox and production credentials and data.
- No public exposure of private evidence files, internal storage references, artist contact details, or administrative data.
- No access to unlicensed audio through guessing identifiers or bypassing catalogue eligibility checks.

Partner credentials must be disabled promptly when access is suspended or the agreement ends. Technical access must reflect the current rights and permission state, not merely a historic approval.

## 8. Usage logging and reporting

For each reportable event, NileSoniq should collect the fields required by the applicable licence and commercial schedule. Depending on the use, these may include:

- Partner identifier and service identifier.
- Song and recording identifier, including ISRC where available.
- Permission category and applicable licence/version.
- Event type, event timestamp, and reporting period.
- Territory or country where lawfully and reliably available.
- Usage quantity or duration, using the agreed measurement definition.
- Transaction, request, or event identifier for deduplication.
- Applicable rate, revenue basis, currency, and adjustments where required.

Reports must be sufficiently detailed to reconcile partner activity to catalogue permissions and financial settlements. Partners must not submit personal end-user data unless it is necessary, lawful, contractually approved, and appropriately protected. Aggregate or pseudonymous reporting should be preferred where it meets the accounting requirement.

NileSoniq must define validation, duplicate detection, late-report handling, corrections, dispute windows, and retention periods in the partner agreement or reporting specification. Reported usage must not be treated as payable until it passes the agreed validation and reconciliation process.

## 9. Royalties, fees, and settlement

No universal external partner rate is established by this policy. Each partner's rates, minimum guarantees, revenue share, fees, currency, deductions, reporting basis, payment timing, taxes, and reconciliation rules must be documented in a separately approved commercial schedule.

The existing standard NileSoniq artist earnings allocation is 75% artist, 20% NileSoniq platform commission, and 5% PesaJet allocation on the applicable gross artist earnings basis. That existing rule must not automatically be applied to every external AI licence without confirming that the partner agreement and approved accounting design expressly use it.

For every partner use case, NileSoniq must determine and document:
- What event or revenue amount creates a royalty obligation.
- Whether the basis is a fixed fee, usage fee, revenue share, minimum guarantee, or combination.
- How the artist and other rights-holder shares are calculated.
- How co-writers, publishers, labels, producers, performers, and other entitled parties are handled.
- How refunds, chargebacks, taxes, currency conversion, and corrections are treated.
- How statements and payments are issued and disputed.

Partner licensing income must be tracked separately from existing streaming, paid-download, advertising, withdrawal, and PesaJet flows until a separately reviewed implementation is approved. No new partner integration may rewrite existing artist balances or historical ledger entries.

## 10. Revocation, expiry, disputes, and takedowns

A permission may expire, be revoked, or become blocked by a rights dispute or other valid restriction. NileSoniq must record the effective time, reason, actor, affected permission, and related evidence or audit event.

After a valid revocation, expiry, or suspension takes effect, NileSoniq must stop authorising new covered uses and notify affected partners within the agreed operational timeframe. Partners must stop the affected use, disable access, and delete or quarantine material as required by the agreement and applicable law.

Revocation does not erase historical usage, valid accrued payment obligations, prior reports, or audit records. Any retention of historical records must be limited to legitimate legal, accounting, security, and dispute-resolution purposes.

A disputed song must be blocked from the affected use while the dispute is reviewed. NileSoniq must preserve the relevant evidence and event history and must not resolve ownership disputes solely on the basis of upload history or popularity.

## 11. Prohibited partner conduct

Unless expressly authorised in a separate valid agreement and supported by the necessary rights, a partner must not:

- Train, fine-tune, evaluate, or improve a model using material licensed only for playback.
- Generate, remix, imitate, or transform music using material licensed only for search or playback.
- Clone or imitate a performer's voice or likeness without the required separate consent.
- Use songs outside the authorised catalogue, territory, term, or purpose.
- Share, sublicense, sell, or redistribute content or credentials to unauthorised third parties.
- Remove or alter ownership, attribution, or rights-management information.
- Circumvent technical restrictions, access controls, reporting, or usage limits.
- Claim that NileSoniq or an artist endorses the partner or its generated output without written approval.
- Use confidential evidence, artist contact details, or non-public platform data for unrelated purposes.
- Continue a blocked use after notice of revocation, expiry, suspension, or dispute.

## 12. Monitoring, audit, and incident handling

NileSoniq should monitor partner access, usage volumes, reporting completeness, unusual activity, and compliance with licence restrictions. Agreements should permit proportionate audits of records relevant to licensed use and royalty calculations, subject to confidentiality and privacy safeguards.

Partners must promptly report suspected credential compromise, unauthorised access, data exposure, material misuse, inaccurate reporting, or other incidents affecting NileSoniq content or rights. NileSoniq should maintain an incident record, assess affected songs and permissions, suspend access where necessary, preserve evidence, and coordinate remediation.

## 13. Roles and approvals

- **Artist/rightsholder:** Provides accurate claims, ownership information, and explicit permissions for the rights they control.
- **Rights reviewer:** Reviews claims and evidence and records separate master and composition outcomes.
- **Senior administrator/founder:** Approves high-impact rights decisions and partner access within delegated authority.
- **Technical operator:** Implements approved access restrictions and maintains security and audit logs; does not grant legal rights.
- **Finance/accounting:** Reconciles validated usage and settlements under the approved commercial schedule.
- **Partner:** Uses material only within the signed licence and supplies accurate usage reports.

No person should approve a rights claim solely because they uploaded the song or benefit financially from the licence. Higher-risk approvals should use separation of duties where practicable.

## 14. Records and policy changes

NileSoniq should preserve the relevant agreement versions, permission records, evidence references, reviewer decisions, partner authorisations, usage reports, audit events, and settlement records in controlled systems.

Changes to this policy must be versioned and approved. A policy update does not silently expand an existing artist permission or partner licence. New or expanded uses require the relevant consent and contractual approval.

## 15. Legal and operational review required

Before external launch, NileSoniq must obtain qualified legal review of:
- Rights clearance and chain-of-title requirements for each use category.
- Copyright, neighbouring rights, performer rights, privacy, data protection, and applicable AI laws.
- Artist and third-party consent language and withdrawal procedures.
- Partner licence terms, liability allocation, warranties, indemnities, audit rights, and dispute resolution.
- Royalty schedules, taxes, cross-border payments, and accounting treatment.
- Data retention, security, and international data-transfer requirements.

This policy is an internal operating framework. It does not itself grant rights, constitute a licence to any partner, prove ownership, or replace a signed artist or partner agreement.

---

## Internal adoption checklist

Before any live AI or external platform licensing:
- [ ] Legal counsel reviews and approves the policy and relevant contract templates.
- [ ] Song-level master and composition rights workflows are operational.
- [ ] Artist distribution agreement and separate permission consent flows are finalised.
- [ ] AI playback and AI training remain separate permissions.
- [ ] AI generation and voice/likeness use have separate consent and review processes.
- [ ] Partner due diligence and approval records are established.
- [ ] API access controls and song-level eligibility checks are tested.
- [ ] Usage reporting, deduplication, reconciliation, and audit logs are tested.
- [ ] Partner-specific commercial schedule and royalty allocation are approved.
- [ ] Finance confirms separate accounting without changes to existing ledgers or PesaJet flows.
- [ ] Revocation, expiry, dispute, suspension, and takedown procedures are tested.
- [ ] No unverified or disputed song is exposed for licensed use.

**End of Internal Operational Policy — Version 1.0**

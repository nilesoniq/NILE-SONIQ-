# NileSoniq — Rights, AI Licensing & Partner Platform Documents

This folder contains NileSoniq's internal policy, legal-review drafts, and technical design documents for music rights management and future external AI/platform partnerships.

**Important:** These documents do not mean that the partner API is live, that songs are cleared for AI use, or that any partner has been granted a licence. Legal and commercial documents require the approvals stated in each document. Database migrations are drafts until separately reviewed, tested, and explicitly approved.

## Artist rights and distribution

1. [Digital Music Distribution Agreement — Draft Version 1.0](artist-distribution-agreement-v1-draft.md)  
   Artist distribution terms, non-exclusive default, territory, term, termination, revenue allocation and separate AI permissions. For legal review; not for acceptance yet.

2. [Artist Rights & Song Permissions Policy — Internal Version 1.0](artist-rights-and-song-permissions-policy-v1.md)  
   Operational rules for song claims, master/composition verification, evidence, granular permissions, revocation and audit.

## External AI and platform partnerships

3. [AI Music Licensing & Partner Usage Policy — Internal Version 1.0](ai-music-licensing-and-partner-usage-policy-v1.md)  
   Permitted AI use categories, partner onboarding, security, usage reporting, revocation and compliance.

4. [Partner API Technical Specification — Version 1.0](partner-api-technical-specification-v1.md)  
   Proposed partner endpoints for catalogue search, rights checks, licensed playback and usage reporting. Proposed routes are not live unless implemented and tested.

5. [Partner Royalty & Revenue Accounting Specification — Version 1.0](partner-royalty-and-revenue-accounting-specification-v1.md)  
   Partner-specific commercial schedules, rights-holder allocation, reconciliation, statements, adjustments and settlement controls.

6. [Partner Database Schema Specification — Version 1.0](partner-database-schema-specification-v1.md)  
   Proposed D1 data model, relationships, constraints, indexes and rollout sequence.

## Database migration draft

- [Partner Platform D1 Migration — Draft v1](../migrations/20261230_partner_platform_v1.sql)  
  Creates new partner-domain tables only. It has **not** been applied to production. Do not run until reviewed, tested on a staging/clone database, backed up, and explicitly approved.

## Current implementation status

- Existing NileSoniq artist/song rights tables are present in production D1.
- Read-only schema audit found no partner-domain tables yet.
- Existing rights foreign-key check returned no violations.
- Partner API endpoints described in the technical specification are proposed, not confirmed live.
- No partner database migration has been executed.
- No artist balances, earnings ledgers, withdrawals, or PesaJet records were changed during this work.

**Document owner:** NileSoniq Ltd  
**Repository:** [nilesoniq/NILE-SONIQ-](https://github.com/nilesoniq/NILE-SONIQ-)

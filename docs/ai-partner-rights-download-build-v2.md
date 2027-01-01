# NileSoniq AI partner rights and download build — v2

## Scope
This is the next isolated development batch for `feature/partner-ai-download-api`.
It is not a production deployment and does not alter the live catalogue.

## Findings from the production read-only audit
- 408 catalogue songs were present at audit time.
- 367 were approved by the ordinary NileSoniq publishing workflow.
- The queried rights tables contained no verified master/composition rights rows or recorded rightsholders.
- No partner AI playback/download permissions were recorded in the audit.
- Ordinary website download permission and the AI-training consent flag are not evidence of AI-download permission.

Counts can change as the live catalogue changes. The audit endpoint must re-query live records.

## Rights model being implemented
A song is eligible for a specific AI use only when:
1. The song is approved and has a valid artist claim and distribution agreement.
2. Master and composition rights are separately verified with verified evidence.
3. Every recorded master and composition rightsholder is verified.
4. Every recorded rightsholder has a current, evidence-backed consent for the exact use:
   - `ai_playback`
   - `ai_download`
   - `ai_training`
5. The partner has an executed, effective agreement and an active matching catalogue grant.
6. Territory and date restrictions match.

An artist-level training flag, ordinary paid-download permission, or a single artist's consent cannot stand in for all rightsholder consents.

## New schema
Migration `20270101_partner_ai_rights_download_v2.sql` is additive and creates:
- per-rightsholder, per-use consent records and append-only consent events;
- separate partner AI-download grants;
- short-lived, one-use download sessions;
- append-only download delivery/billing usage records;
- versioned partner-specific download rates.

The migration is deliberately separate from the earlier partner-platform migration. Apply neither to production until both are validated on an isolated database, reviewed together, backed up and explicitly approved.

## Commercial accounting
- Store money as integer minor units with an explicit ISO-4217 currency.
- Snapshot the applied price version and amount on each successful delivery.
- Never recalculate historical events using a renewed rate.
- Ordinary UGX 500 public downloads and their existing earnings ledger remain separate.
- Do not mark an AI partner as paid merely because a local ledger entry exists; settlement requires a confirmed payment record/provider integration.

## Deployment and Vercel usage
- Work on this feature branch only.
- Run local/CI tests and static checks first.
- Do not trigger Vercel preview deployments for each commit.
- Use one consolidated preview after the batch is complete, if needed.
- Do not merge, apply D1 migrations, create production credentials, configure secrets or deploy production without explicit approval.

## Implemented on the development branch
- Founder-only read-only readiness report: `GET /api/rights/admin/ai-readiness`.
- Artist-submitted, evidence-backed rightsholder consent requests: `POST /api/rights/ai-consents`.
- Founder review queue: `GET /api/rights/admin/ai-consents`.
- Founder grant/reject/revoke endpoint: `POST /api/rights/admin/ai-consents/{consent_id}/review`.
- Partner rights checks now require current consent from every recorded master/composition rightsholder for the exact requested use.
- Protected playback delivery rechecks those consents immediately before serving media.
- Integration tests include a fail-closed case where one rightsholder has not consented.

These changes are branch-only. The new migration has not been applied to production. Until it is applied to an isolated test database and the code is deployed together, the production partner rights routes must not be treated as having this new consent workflow.

## Still to complete in this development batch
- Founder dashboard UI for rights readiness and consent review.
- Partner AI-download authorisation and protected R2 delivery.
- Download-scope authentication, quota enforcement, idempotency and one-use token tests.
- Commercial schedule/rate integration and immutable billing ledger tests.
- End-to-end test run and review of migration against a fresh D1 clone.

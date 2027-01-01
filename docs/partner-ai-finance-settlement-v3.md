# NileSoniq AI partner finance and settlement — v3

## Agreed payment routes
- Uganda collections: existing PesaJet integration.
- International collections: a separately approved card gateway that can onboard NileSoniq and settle to the verified company bank account. Provider selection and credentials remain pending.
- AI partners: legal verification, executed agreement, approved catalogue/use grants, versioned commercial schedule, invoice and reconciled payment.
- Artist payouts: provider-supported Uganda mobile money and bank/international routes, subject to the provider's actual country/currency corridors and recipient verification.

Google Play Billing is not the default AI-partner invoice route. It is only relevant to eligible purchases inside an Android app and must not be treated as a general B2B API invoice processor.

## Cash-before-royalty rule
1. AI usage is recorded in the existing partner usage/download ledgers.
2. An approved production royalty calculation is attached to an invoice.
3. Payment receipts are stored separately from usage and invoices.
4. A receipt is cash-confirmed only after a trusted signed provider event or an approved bank-reconciliation action. A pending payment, invoice, usage record, provider request, or screenshot alone is not confirmed cash.
5. An invoice can become paid only when confirmed receipts cover its full amount.
6. Artist royalty postings are allowed only for a fully paid invoice, a confirmed receipt, and approved production allocations.
7. Each receipt/allocation pair is unique, preventing duplicate artist credits.
8. A reversal or chargeback must create an adjustment/reversal trail; financial history is not deleted.

## New additive schema
Migration `20270101_partner_finance_settlement_v3.sql` creates:
- partner invoices and provider/bank payment receipts;
- append-only receipt-state and finance-audit events;
- cash-gated royalty postings;
- separate AI artist balances and append-only ledger;
- payout methods using provider recipient references and masked labels (no raw card/bank details);
- payout requests with idempotency and provider references.

It does not alter the existing consumer artist wallet, normal earnings, withdrawals, PesaJet implementation, or public catalogue.

## Provider boundary
PesaJet remains the Uganda route and should be connected to this finance ledger through a dedicated AI-partner payment reference and verified webhook mapping, without changing ordinary PesaJet flows. The international card gateway is deliberately provider-neutral until NileSoniq confirms an approved provider and obtains production credentials. Do not claim live card collection or payout support before onboarding and sandbox tests pass.

## Development API implemented on the feature branch
- Founder-only invoice creation from an approved production royalty calculation: `POST /api/partner/finance/invoices`.
- Founder-only receipt registration and evidence-backed manual confirmation: `POST /api/partner/finance/receipts` and `POST /api/partner/finance/receipts/{id}/confirm`.
- Invoice reconciliation uses confirmed receipts only: `POST /api/partner/finance/invoices/{id}/reconcile`.
- Artist royalty posting requires a paid invoice, confirmed cash, approved allocations and an exact artist-ID payee mapping: `POST /api/partner/finance/invoices/{id}/post-royalties`.
- Artist-only payout method submission (pending verification) and payout requests: `POST /api/partner/finance/artist/payout-methods` and `POST /api/partner/finance/artist/payout-requests`.
- Founder payout review and evidence-backed manual payout confirmation: `POST /api/partner/finance/payout-requests/{id}/review` and `POST /api/partner/finance/payout-requests/{id}/confirm`.
- Read-only artist and Founder views remain available at the existing GET endpoints.

## Provider and rollout limitations
- PesaJet AI-partner receipts can currently be registered and manually reconciled by the Founder against a real provider transaction and evidence reference. The ordinary PesaJet webhook and consumer payment flows are not changed. Automated signed PesaJet webhook mapping remains a separate integration task.
- International card collection is explicitly blocked until NileSoniq approves and connects a provider. No card processor or credentials are assumed.
- Payout requests do not send money automatically. A request stays pending until Founder review; a payout is marked paid and debited only after the Founder records a real provider transaction and evidence reference. Provider-issued recipient references are required; payout methods remain pending verification until activated.
- External rightsholders without a verified NileSoniq artist account mapping are blocked from automatic artist credit. They must be mapped through a separately reviewed process; funds are not assigned to another artist.

This is still a development-branch implementation, not a live settlement integration. Artist and Founder finance UI, automated signed provider webhooks, reversals/chargebacks, provider sandbox tests, isolated D1 migration validation and full end-to-end tests remain outstanding. Do not apply this migration to production or deploy production credentials without explicit approval.


## Signed PesaJet AI invoice webhook — v4 draft
- The existing PesaJet webhook first verifies its HMAC signature, then matches only a pre-registered `pesajet` receipt by its provider reference.
- A success event must include a provider transaction ID and exactly match the receipt amount and ISO currency. The amount is converted to the currency's minor-unit scale before comparison.
- The receipt update, append-only event, invoice reconciliation and finance audit record are committed together. Duplicate event hashes and provider transaction IDs are protected by unique indexes.
- Failed/declined/expired/cancelled events mark only a pending receipt failed; they never count as cash.
- A matched AI invoice reference is consumed by this handler and is not passed into ordinary wallet, signup, subscription or withdrawal payment handlers.
- A successful webhook confirms cash and reconciles the invoice only. Artist royalty posting remains a separate Founder action and remains blocked until the invoice is fully paid and the production calculation/allocation checks pass.
- Migration `20270101_partner_finance_pesajet_webhook_v4.sql` is additive and must be tested on isolated staging D1. It is not applied to production.

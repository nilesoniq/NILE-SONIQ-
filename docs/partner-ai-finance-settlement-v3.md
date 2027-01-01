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

## Not yet production-ready
This is a schema foundation, not a live settlement integration. Worker endpoints, payment webhook adapters, artist-facing AI earnings UI, Founder finance UI, isolated D1 migration validation and full end-to-end tests remain required. Do not apply this migration to production or deploy production credentials without explicit approval.

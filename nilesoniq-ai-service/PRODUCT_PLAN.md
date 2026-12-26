# NileSoniQ AI — Global Service Product Plan

Status: planning and isolated implementation branch. This document does not deploy or change the live NileSoniQ site.

## Product goal

Offer NileSoniQ's music and artwork authenticity analysis to customers worldwide. The first payment market is Uganda (UGX); the product, accounts, API and reports should be designed for international users from the start.

The service is an analysis aid, not a legal certification or proof of authorship. Until independent evaluation supports stronger claims, results must be described as estimates with confidence/limitations and a clear human-review path.

## Customer groups

1. Independent artists, producers and creators — one-off checks and small prepaid bundles.
2. Record labels, distributors and studios — team workspaces, monthly quotas, batch submissions and downloadable reports.
3. Platforms and developers — metered API access, API keys, usage logs, rate limits and webhooks.

## Initial product scope

- Public product landing page with plain-language explanation, examples, pricing and limitations.
- Customer registration, email verification, login, account recovery and profile.
- Private dashboard for audio and artwork submissions, job status, results and report history.
- Prepaid credit wallet denominated in UGX for the first launch.
- Payment initiation, verified payment callbacks, idempotent crediting, receipts and refunds/adjustments audit trail.
- Usage metering before and after analysis; per-plan file-size, duration, concurrency and retention limits.
- Business workspaces, API keys (shown once, stored hashed), scoped permissions, revocation and usage analytics.
- Admin console for customer support, pricing, abuse review, payment reconciliation and service health.
- Separate internal model/training operations. Customer submissions are never training data by default.

## Global-ready, Uganda-first payments

- Store monetary amounts as integer minor units with explicit ISO currency codes; never assume every country uses UGX.
- Launch checkout in UGX using the approved Uganda payment provider already available to NileSoniq, after verifying its current API and callback contract.
- Keep a provider abstraction so additional payment providers and currencies can be added later.
- Do not accept a browser redirect as proof of payment. Only a verified server-to-server callback or provider-side status confirmation may credit an account.
- Make payment callbacks idempotent and reconcile provider transactions against an immutable ledger.
- Do not store card data or payment credentials.

## Detection and reporting safeguards

- Keep the current production detector independent until a candidate passes evaluation and is explicitly approved.
- Audio and artwork are separate analysis tasks and separate model/evaluation tracks.
- Do not describe a probability as certainty or claim a specific generator unless validated evidence supports it.
- Show model/version, analysis date, evidence summary, confidence/limitations and report ID.
- Provide a human-review/dispute route.
- No customer upload is added to training datasets without separate, explicit, dated rights-holder consent and human review.
- Keep customer media private; use short-lived access URLs and a documented retention/deletion policy.

## Architecture direction

- Cloudflare Worker: public API, authentication/session enforcement, authorization, rate limits, job orchestration, payment callbacks and audit events.
- D1: customers, workspaces, plans, subscriptions/credit ledger, jobs, reports, API-key metadata, payments and audit records. Use migrations and staging first.
- R2: private customer media and generated reports, with per-object access controls and retention.
- Queue/Workflow: asynchronous analysis jobs with retry and dead-letter handling.
- Existing AIGM detector: called behind a server-side adapter; never expose internal secrets or training endpoints.
- Modal: isolated model experiments only. It is not part of the public customer request path until a separately reviewed inference design exists.
- Public web UI: separate route/app from the existing music-streaming UI; do not replace or rewrite the current 720 KB homepage as part of the first milestone.

## Delivery milestones

### M0 — Discovery and safeguards
- Map current staging Worker, D1, R2, auth and payment integrations.
- Confirm exact existing detector request/response contract and Uganda payment provider contract.
- Define data model, threat model, pricing units and per-check compute cost.
- Keep all changes isolated to a feature branch and staging.

### M1 — Customer service foundation
- New service landing page and customer account flows.
- Customer/workspace tables, roles and audit events.
- Upload validation and private storage.
- Job status lifecycle with no public paid launch yet.

### M2 — Billing and metering (staging)
- UGX credit ledger, package configuration, provider checkout and verified callbacks.
- Idempotency, refunds/adjustments and reconciliation tests.
- No real customer charges until provider verification and owner approval.

### M3 — Detection integration (staging)
- Connect existing detector through a private adapter.
- Audio and artwork result schemas, report generation and retention controls.
- Load, security, privacy and abuse tests.

### M4 — Private beta
- Invite-only test users, initially free or owner-issued credits.
- Measure cost per audio minute/image, accuracy by class, false positives/negatives, latency and support burden.
- Confirm unit economics before paid public launch.

### M5 — Worldwide public launch
- Public signup and self-service billing.
- Uganda payment method first; add international providers after compliance and commercial review.
- Business plans, API documentation and developer key management.

## Launch gates

No public paid launch until:
- independent validation is sufficient for each advertised claim;
- data protection, consent, copyright, privacy and retention terms are published;
- payment callbacks, ledger, refunds and reconciliation pass tests;
- rate limits, upload limits, abuse controls and incident monitoring are active;
- support and dispute process exists;
- per-check cost and gross margin are measured;
- owner explicitly approves launch and real-money charging.

## Non-goals for the first release

- Building a foundation music-generation model.
- Automatically training on customer uploads.
- Replacing the live NileSoniq detector.
- Automatically promoting a candidate model.
- Claiming definitive AI authorship or identifying a generator without validated evidence.

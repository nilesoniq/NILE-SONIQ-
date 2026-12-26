# NileSoniQ AI customer foundation — implementation status

Updated: 2026-12-26

## Isolated staging resources

- Cloudflare Worker: `nilesoniq-ai-customer-staging`
- Worker URL: `https://nilesoniq-ai-customer-staging.nilesoniq.workers.dev`
- D1: `nilesoniq-ai-customers-staging`
- R2: `nilesoniq-ai-customer-staging`
- Preview UI: `https://nilesoniq-ai-preview.pages.dev`
- Allowed browser origin: preview UI only.
- No production NileSoniq Worker or production database was modified.

## Implemented in this branch

- Customer account, session, workspace, membership, upload, analysis and audit tables.
- Email-verification token fields.
- Dedicated Worker with health, registration, verification, login, logout and current-account endpoints.
- Passwords use PBKDF2-HMAC-SHA-256 (310,000 iterations) with per-account random salts.
- Session tokens are random, stored only as SHA-256 hashes, and delivered in Secure, HttpOnly cookies.
- Private R2 upload endpoint accepts audio up to 25 MB and artwork up to 12 MB.
- Customer upload objects are stored under random, customer-scoped keys.
- Analysis endpoint deliberately returns 503 until a validated detector adapter is connected.
- Payments are not implemented or enabled.

## Important activation blockers

1. Configure a dedicated Cloudflare Worker secret named `RESEND_API_KEY` for the customer staging Worker, plus verify the sender identity. The value must be added in Cloudflare Secrets; never commit it to GitHub or send it in chat. Until then, registration fails safely and no customer account is activated.
2. Run live tests for the Worker health endpoint, email verification, login/session cookie behavior on the target browser, upload content validation and object access isolation.
3. Improve media signature inspection, upload throttling, CSRF protections and retention/deletion workflows before any public beta.
4. Add the detector adapter only after confirming its real request/response contract and confidence calibration.
5. Keep payment endpoints absent until PesaJet customer collection, webhook verification, ledger, refunds and reconciliation are implemented and tested.

## Not live

- No public signup is announced or enabled for customers.
- No AI analyses are run or charged.
- No payments, credits, subscriptions or API keys are active.
- No model training or production deployment has been started.


## Email verification delivery update — 2026-12-26
- Staging customer Worker now uses the Cloudflare Email Service `send_email` binding named `EMAIL`; no Resend API key is required for this staging flow.
- Sender is restricted to `verify@mail.nilesoniq.com`.
- Cloudflare Email Sending reports `mail.nilesoniq.com` enabled and DNS status `ready`; account recipient mode is `arbitrary` with a 200/day quota and zero usage at inspection.
- The staging Worker was redeployed with D1, R2, staging vars, and EMAIL binding. Deployment ID: `a70ec1bb7f2449b8a08b701f02a53151`.
- Secret values were not read or exposed. Existing `nilesoniq-mail` and production NileSoniQ Workers were not modified.
- Delivery is not yet end-to-end tested; do not claim signup verification works until a real registration email is received and the link successfully verifies.

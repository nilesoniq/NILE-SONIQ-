# Worker recovery findings

Date: 2026-12-29

## Protected state
- This branch was created from `main`.
- `worker.js` remains unchanged from `main` (blob SHA: `e05c87cc42899d69f14e48c304c7fa4cbc47da5e`).
- The live Cloudflare Worker was not changed or redeployed.

## Comparison copy
- `worker-cloudflare-630-reference.js` is the source currently returned by Cloudflare's script-content endpoint.
- It is a version 630 reference, not the live version 629 source.
- Do not deploy or promote this file as a replacement for the live Worker.

## Initial feature-string comparison
The following advertising identifiers were not found in either the current GitHub `worker.js` or the Cloudflare 630 reference: `adRevenue`, `ad_revenue`, `ad-revenue`, `adsterra`, `confirmedAdvertising`, `advertisingEarnings`, `placement_id`, and `impressions`.

## Important discovery from Git history
The GitHub commits associated with the advertising work show the changes were made to `index.html`, not `worker.js`. For example:
- `3e4c7a94e9313569dabef796711f0c4ee03fb65e`: “Add protected advertising revenue reports to admin dashboard” — changed `index.html`.
- `ee190627a137bc6854e26d8d04612451ff338097`: “Redesign artist advertising earnings and combine confirmed ad share” — changed `index.html`.
- `7e2efebde16d42a4a4e467d4f8e45656ab2445c3`: “Fix Adsterra admin report refresh wording” — changed `index.html`.

This means the visible advertising dashboard work cannot be restored by copying advertising UI code into `worker.js`. The missing production behavior must be traced to the correct Worker/API source and the matching frontend file.

## Next safe step
Recover and inspect the exact version 629 source if possible, and separately inspect the relevant `index.html` history and the `nilesoniq-ad-reports` Worker. Do not merge this reference file into `main` or deploy it until those checks are complete.

## Follow-up verification — 2026-12-29

### Current frontend (main/index.html)
- Current index.html (blob SHA: eefdc1c17520128d4bf900d84fe7a127639b2186) still contains the admin Advertising Revenue panel and its calls to:
  - GET /api/admin/ad-revenue
  - POST /api/admin/ad-revenue-sync
- It also contains the artist advertising display fields artistAdContribution and artistAdConfirmedEarnings.
- The artist dashboard reads stats.confirmedAdvertisingEarnings and stats.advertisingContributionPercent, and adds confirmed ad earnings to the displayed total.
- Relevant frontend code is present; do not replace or rebuild it without evidence that it is damaged.

### GitHub backend mismatch
- Current main/worker.js blob SHA remains e05c87cc42899d69f14e48c304c7fa4cbc47da5e (674,805 characters).
- Searches of this exact file found none of the API route or response-field identifiers above, including /api/admin/ad-revenue, ad-revenue-sync, confirmedAdvertisingEarnings, or advertisingContributionPercent.
- Therefore the current GitHub worker.js is not a faithful source copy of the live version 629 advertising functionality. Do not deploy it over production.

### Live Cloudflare state
- Cloudflare deployment list confirms nile-soniq-auth deployment a061457c-2c10-4b85-9590-42ca9ccf4d339 has version 629 at 100% traffic.
- Version 629 annotation says it includes net confirmed artist advertising earnings in combined balances and withdrawal checks, while preserving music earnings, payout fees, and no ledger credits.
- Version 628 annotation says it routes Adsterra revenue endpoints through the admin router while preserving artist contribution and reports.
- Version 627 annotation says it combines admin Adsterra reports with artist advertising contribution stats, read-only and without ledger credits.
- Cloudflare version-detail API returns metadata and bindings for versions 629/628, but not their source code. The regular script-content endpoint returns latest uploaded version 630, not active 629.
- No Cloudflare Worker was modified or redeployed during this inspection.

### Recovery conclusion
- Keep the live nile-soniq-auth version 629 untouched.
- Keep nilesoniq-ad-reports separate; it is a different Worker responsible for scheduled Adsterra report imports and exchange-rate capture, not a replacement for nile-soniq-auth.
- The next requirement is to recover the exact active 629 source from an authorized source (for example a trusted local Wrangler/Cloudflare export or a previously saved exact source artifact), then validate and synchronize that exact source into GitHub worker.js.
- Do not use version 630 as a substitute, do not guess missing backend routes, and do not change artist credits or payout logic.
## Exact-source recovery attempt — 2026-12-29

- Queried Cloudflare's version-detail endpoint for active version 629 and prior version 628. It returns version metadata, runtime settings and bindings only; no source bundle or script text.
- Queried the version content through the ordinary Worker content endpoint; that endpoint serves the latest uploaded source (version 630), not the active 629 source.
- Queried GitHub code search in the NileSoniq organization for /api/admin/ad-revenue, ad-revenue-sync, confirmedAdvertisingEarnings and advertisingContributionPercent; no indexed source matches were returned.
- Searched the user's Library for a saved exact version-629 Worker source artifact; no such source file was found in the returned results.
- No source was guessed, synthesized or deployed. Production remains on version 629 at 100% traffic.

### Blocker
The connected Cloudflare API access available here does not expose the source code of an older specific Worker version. To synchronize GitHub safely, we need an exact export of active version 629 from an authorized Cloudflare CLI/dashboard environment or a previously saved copy. Version 630 and the current GitHub worker.js are not substitutes.

## Read-only advertising API restoration — 2026-12-29

Updated `worker.js` on `worker-recovery` only (commit `fbe41b4276f00651061ccf748508d468ba8aa8a4`).

Added:
- `GET /api/admin/ad-revenue`: Founder/Super Admin protected report summary, daily rows, and latest sync-run history.
- `POST /api/admin/ad-revenue-sync`: returns the count of saved Adsterra report rows for the existing frontend refresh button. It does not start a second import; the separate `nilesoniq-ad-reports` Worker remains responsible for importing network reports.
- Artist dashboard fields `confirmedAdvertisingEarnings` and `advertisingContributionPercent`, calculated from confirmed Adsterra placement `31354269`, verified USD/UGX rates, and eligible song-page traffic.

Safety:
- No artist wallet or `artist_earning_ledger` writes were added.
- No artist balances, withdrawals, payout calculations, database rows, or production Workers were changed.
- Advertising earnings use the existing net rate (75%) after the 20% platform commission and 5% PesaJet allocation.
- Missing/stale exchange rates or query errors safely return zero advertising earnings.
- The dashboard's existing music earnings and available-balance calculation were left unchanged.

Validation:
- Entire recovery-branch Worker source passed a JavaScript syntax parse.
- D1 read-only inspection confirmed the eligible placement mapping exists and saved Adsterra reports exist; the currently saved eligible-placement revenue is USD 0, so no positive artist ad earnings are currently calculated.
- Read-only traffic attribution matched 151 song-page paths and 640 visits across 51 artists in the inspected data.
- GitHub `main/worker.js` remains unchanged at blob SHA `e05c87cc42899d69f14e48c304c7fa4cbc47da5e`.
- This is not yet deployed, and authenticated HTTP endpoint tests have not been run. Keep production on Cloudflare version 629 until a full test and review.

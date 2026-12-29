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

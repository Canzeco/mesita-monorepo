# D. Gone

- **web-business** as the Second Stage business console — deleted 2026-10-10 (MESITA-2089, #2094); the Business app came back on real data in MESITA-3103 (B2).
- **web-validate** ([check.mesita.ai](http://check.mesita.ai), Mesita Validate) — gone: deleted 2026-10-10 with Second Stage; history at `1305c4b2`; the folder was removed by MESITA-2089 (#2094).
- **mobile-consumer** (the native guest app) — deleted 2026-10-10 with Second Stage; history at `1305c4b2`; the folder was removed by MESITA-2089 (#2094). It came back as the Expo guest app (A2).
- **web-consumer** (the web guest app: [mesita.ai](http://mesita.ai)'s guest pages, [consumer.mesita.ai](http://consumer.mesita.ai), the 308s of [partners.mesita.ai](http://partners.mesita.ai)) — deleted 2026-12-07 (MESITA-6289); history at its last commit before that PR. `apps/mobile-consumer` is the only guest app. Old guest links on mesita.ai answer with an Open Mesita page from web-landing (`src/app/[...path]/route.ts`), and Stripe Checkout returns land on `/app/return` (`src/app/app/return/route.ts`), which opens the phone app.
- **mobile-business** (the native business scaffold) — gone: deleted 2026-10-10 with Second Stage; history at `1305c4b2`; the folder was removed by MESITA-2089 (#2094).

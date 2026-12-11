# F1. The pages

Every `page.tsx` under `apps/web-admin/src/app` and `apps/web-business/src/app`: 33 in Admin (25 pages, `/brand`, 7 redirects) and 25 in Business (19 pages, 6 redirects). Kind is **page** or **redirect** (it only sends the visitor elsewhere). A label is the rail or menu row, from each route's `nav.ts` and `components/Sidebar.tsx` in Admin, and from `PLACE_TAB_META` in `components/shell/place-tab-meta.ts` in Business. A route added later joins this table in the PR that adds it. How each page looks is §F4; what each does is [Apps](../apps/README.md).

**Admin console** — directories under `apps/web-admin/src/app/`; the rail groups are Places · People · Configurations · System · Activity, with Account at its foot.

| Path | Label (group) | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no rail) | `page.tsx` | page | Google sign-in for Mesita staff; a signed-in admin goes on to the console |
| `/manage-multiple` | Multiple Places (Places) | `(app)/manage-multiple` | page | Work on many places at once: Google Search · Mesita Search · Mesita Create · Mesita Edit · Mesita Delete |
| `/manage-single` | Single Place (Places) | `(app)/manage-single` | page | Find one place by name or Google Place ID; it opens in the Business app's Admin tab |
| `/manage-reservations` | Reservations (Places) | `(app)/manage-reservations` | page | Every reservation ticket, newest first, with its calls |
| `/credit-lines` | Credit Lines (Places, with a count) | `(app)/credit-lines` | page | Credit line requests, live lines and history: approve, reject, end |
| `/consumers` | Consumers (People) | `(app)/consumers` | page | Every guest on Mesita, newest first |
| `/managers` | Managers (People) | `(app)/managers` | page | Everyone who runs a place on Mesita Business, one block per person with each place they run |
| `/verifications` | Verifications (People) | `(app)/verifications` | page | Requests to run a place, waiting on Mesita |
| `/partners` | Referrals (People) | `(app)/partners` | page | Referral codes and their commissions |
| `/admin-config` | Admins (People) | `(app)/admin-config` | page | The super-admin allowlist: add or remove a person by email |
| `/models-config` | Models (Configurations) | `(app)/models-config` | page | Which AI model each job runs on, and what a run costs |
| `/families` | Atlas (Configurations) | `(app)/families` | page | Which Google categories are allowed on Mesita |
| `/enricher-config/creation` | Creation (Configurations) | `(app)/enricher-config/creation` | page | The Create function: its steps and their settings |
| `/enricher-config/uprich` | Updation (Configurations) | `(app)/enricher-config/uprich` | page | Enrich and Update on one page: their steps and settings |
| `/filters-config` | Discovery (Configurations) | `(app)/filters-config` | page | Discovery's lanes and feeds: the numbers in each score |
| `/reservations-config` | Reservations (Configurations) | `(app)/reservations-config` | page | The Reservationist's settings: call cost, retries |
| `/payments-config` | Offers (Configurations) | `(app)/payments-config` | page | The voucher package every place offers, the Pay Bill offer and its numbers |
| `/pricing` | Pricing (Configurations) | `(app)/pricing` | page | Every price on the platform, set by hand |
| `/manage-database` | Database (System) | `(app)/manage-database` | page | Delete one guest or one place, or reset the database |
| `/notifications` | Notifications (System) | `(app)/notifications` | page | The push switches |
| `/security` | Limits (System) | `(app)/security` | page | The abuse limits with their hits, recent hits, suspended guests, the last closed tickets |
| `/logs` | Logs (Activity) | `(app)/logs` | page | The recent activity feed |
| `/billing-test` | Ping (Activity) | `(app)/billing-test` | page | Runs every probe; the Apify scrapers' runs and cost |
| `/cost` | Cost (Activity) | `(app)/cost` | page | US dollars per place after Google's free cap |
| `/account` | Account (rail foot) | `(app)/account` | page | The signed-in operator and sign-out |
| `/brand` | none (unlisted) | `(app)/brand` | page | The brand guidelines page (§B), drawn from the generated tokens and changed only through `brand.json` |
| `/enricher-config` | — | `(app)/enricher-config` | redirect | to Creation |
| `/enricher-config/[...slug]` | — | `(app)/enricher-config/[...slug]` | redirect | to Creation |
| `/enricher-config/enrichment` | — | `(app)/enricher-config/enrichment` | redirect | to Updation |
| `/enricher-config/updating` | — | `(app)/enricher-config/updating` | redirect | to Updation |
| `/general-config` | — | `(app)/general-config` | redirect | to `/models-config` |
| `/manage-multiple/[...slug]` | — | `(app)/manage-multiple/[...slug]` | redirect | to `/manage-multiple` |
| `/payments-config/credits-limit` | — | `(app)/payments-config/credits-limit` | redirect | to `/credit-lines?tab=all` |

A feature flag has no page: it changes by a migration on `app_config.feature_flags`.

**Mesita Business** — directories under `apps/web-business/src/app/`; a place's pages are `PLACE_TABS` in `src/lib/routes.ts`, at `/places/[id]/&lt;tab&gt;`, in the menu's two groups, Monitor and Manage.

| Path | Label | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no menu) | `page.tsx` | page | Google sign-in for owners and their teams |
| `/auth/post-signin` | — | `auth/post-signin` | redirect | Sends a fresh session to its one place, a deep link, or Places |
| `/places` | Places | `(console)/places` | page | The place switcher: the selected place, yours, and every other place to find and claim |
| `/claim/[placeId]` | Claim your place | `(console)/claim/[placeId]` | page | Claim one place; an owner goes straight to the place |
| `/add` | Add a place | `(console)/add` | page | Find a place you don't run yet on Mesita or Google Maps; Claim, or Add and claim, opens the claim |
| `/account` | Account | `(console)/account` | page | Your Google account, language and sign-out |
| `/places/[id]/views` | Views | `(console)/places/[id]/views` | page | Who saw your place online |
| `/places/[id]/visits` | Visits | `(console)/places/[id]/visits` | page | Every bill at your place and how it was paid |
| `/places/[id]/vouchers` | Vouchers | `(console)/places/[id]/vouchers` | page | Prepayments guests bought here |
| `/places/[id]/bids` | Bids | `(console)/places/[id]/bids` | page | Guests' bids for credits sent to this place, and Accept; a 404 while the `bids` flag is off |
| `/places/[id]/gifts` | Gifts | `(console)/places/[id]/gifts` | page | Credit a guest sent a friend |
| `/places/[id]/money` | Card payments | `(console)/places/[id]/money` | page | Card payments through Stripe |
| `/places/[id]/payouts` | Payouts | `(console)/places/[id]/payouts` | page | Money Stripe sent to the place's bank |
| `/places/[id]/customers` | Customers | `(console)/places/[id]/customers` | page | Guests who saved, visited or hold credit here |
| `/places/[id]/profile` | Profile | `(console)/places/[id]/profile` | page | What guests read about the place: the editor, its preview, Google reviews |
| `/places/[id]/premier` | Premier | `(console)/places/[id]/premier` | page | Ad spots on Home and the Map, marked Promoted: the plan and its price |
| `/places/[id]/payments` | Payments | `(console)/places/[id]/payments` | page | Stripe, the Credit Account and its credit lines, Buy Credits, Pay Bill and Bids on one page; its first view is the onboarding (`payments/OnboardingView.tsx`) |
| `/places/[id]/general` | General | `(console)/places/[id]/general` | page | Reservations, Notifications, Team and Leave place |
| `/places/[id]/all` | All | `(console)/places/[id]/all` | page | Every Mesita Suite product, current and coming |
| `/places/[id]/admin` | Admin (Mesita staff only) | `(console)/places/[id]/admin` | page | Staff tools for one place |
| `/places/[id]/onboard` | — | `(console)/places/[id]/onboard` | redirect | to Payments |
| `/places/[id]/credits` | — | `(console)/places/[id]/credits` | redirect | to `payments#credits-account` |
| `/places/[id]/reservations` | — | `(console)/places/[id]/reservations` | redirect | to `general#reservations` |
| `/places/[id]/settings` | — | `(console)/places/[id]/settings` | redirect | to `general#settings` |
| `/places/[id]/reviews` | — | `(console)/places/[id]/reviews` | redirect | to `profile#reviews` |

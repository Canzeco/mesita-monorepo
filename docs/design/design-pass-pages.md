# F1. The pages

Every `page.tsx` under `apps/web-admin/src/app` and `apps/web-business/src/app` on main, read on 2026-12-05 and checked again on 2026-12-08: 33 in Admin (25 pages that get a pass, `/brand`, 7 redirects; `/money-issues`, `/flags-config`, `/feedback` and 4 old redirects are removed; `/pricing` came later) and 24 in Business (18 pages, 6 redirects). Kind is **page**, **redirect** (it only sends the visitor elsewhere and gets no pass) or **removed**. A label is the rail or menu row, from each route's `nav.ts` and `components/Sidebar.tsx` in Admin, and from `PLACE_TAB_META` in `components/shell/place-tab-meta.ts` in Business. A route added later joins this table in the session that adds it.

**Admin console** — directories under `apps/web-admin/src/app/`; the rail groups are Places · People · Configurations · System · Activity, with Account at its foot (MESITA-6255).

| Path | Label (group) | Directory | Kind | Purpose | Pass |
| --- | --- | --- | --- | --- | --- |
| `/` | Sign-in (no rail) | `page.tsx` | page | Google sign-in for Mesita staff; a signed-in admin goes on to the console | [MESITA-5676](https://linear.app/canzeco/issue/MESITA-5676) |
| `/admin-config` | Admins (People) | `(app)/admin-config` | page | The super-admin allowlist: add or remove a person by email | [MESITA-5678](https://linear.app/canzeco/issue/MESITA-5678) |
| `/manage-database` | Database (System) | `(app)/manage-database` | page | Delete one guest or one place, or reset the database | [MESITA-5679](https://linear.app/canzeco/issue/MESITA-5679) |
| `/manage-multiple` | Multiple Places (Places) | `(app)/manage-multiple` | page | Work on many places at once: Google Search · Mesita Search · Mesita Create · Mesita Edit · Mesita Delete | [MESITA-5680](https://linear.app/canzeco/issue/MESITA-5680) |
| `/manage-single` | Single Place (Places) | `(app)/manage-single` | page | Find one place by name or Google Place ID; it opens in the Business app's Admin tab | [MESITA-5682](https://linear.app/canzeco/issue/MESITA-5682) |
| `/manage-reservations` | Reservations (Places) | `(app)/manage-reservations` | page | Every reservation ticket, newest first, with its calls | [MESITA-5684](https://linear.app/canzeco/issue/MESITA-5684) |
| `/consumers` | Consumers (People) | `(app)/consumers` | page | Every guest on Mesita, newest first | [MESITA-5689](https://linear.app/canzeco/issue/MESITA-5689) |
| `/managers` | Managers (People) | `(app)/managers` | page | Everyone who runs a place on Mesita Business, one block per person with each place they run | [MESITA-5692](https://linear.app/canzeco/issue/MESITA-5692) |
| `/money-issues` | Money issues (was Manage) | `(app)/money-issues` | removed by Genesis M | Stuck or failed payments and the nightly money check's findings | none |
| `/credit-lines` | Credit Lines (Places, with a count) | `(app)/credit-lines` | page | Credit line requests, live lines and history: approve, reject, end | [MESITA-5696](https://linear.app/canzeco/issue/MESITA-5696) |
| `/models-config` | Models (Configurations) | `(app)/models-config` | page | Which AI model each job runs on, and what a run costs | [MESITA-5698](https://linear.app/canzeco/issue/MESITA-5698) |
| `/families` | Atlas (Configurations) | `(app)/families` | page | Which Google categories are allowed on Mesita | [MESITA-5701](https://linear.app/canzeco/issue/MESITA-5701) |
| `/enricher-config/creation` | Creation (Configurations) | `(app)/enricher-config/creation` | page | The Create function: its steps and their settings | [MESITA-5705](https://linear.app/canzeco/issue/MESITA-5705) |
| `/enricher-config/uprich` | Updation (Configurations) | `(app)/enricher-config/uprich` | page | Enrich and Update on one page: their steps and settings | [MESITA-5705](https://linear.app/canzeco/issue/MESITA-5705) |
| `/filters-config` | Discovery (Configurations) | `(app)/filters-config` | page | Discovery's lanes and feeds: the numbers in each score | [MESITA-5711](https://linear.app/canzeco/issue/MESITA-5711) |
| `/reservations-config` | Reservations (Configurations) | `(app)/reservations-config` | page | The Reservationist's settings: call cost, retries | [MESITA-5714](https://linear.app/canzeco/issue/MESITA-5714) |
| `/payments-config` | Offers (Configurations) | `(app)/payments-config` | page | The voucher package every place offers, the Pay Bill offer and its numbers | [MESITA-5718](https://linear.app/canzeco/issue/MESITA-5718) |
| `/pricing` | Pricing (Configurations) | `(app)/pricing` | page | Every price on the platform, set by hand (MESITA-6354) | none |
| `/flags-config` | Flags (was Configurations) | `(app)/flags-config` | removed by [MESITA-6253](https://linear.app/canzeco/issue/MESITA-6253) | Feature flags; a flag now changes by a migration on `app_config.feature_flags` | [MESITA-5721](https://linear.app/canzeco/issue/MESITA-5721) |
| `/security` | Limits (System) | `(app)/security` | page | The abuse limits with their hits, recent hits, suspended guests, the last closed tickets | [MESITA-5725](https://linear.app/canzeco/issue/MESITA-5725) |
| `/logs` | Logs (Activity) | `(app)/logs` | page | The recent activity feed | [MESITA-5729](https://linear.app/canzeco/issue/MESITA-5729) |
| `/feedback` | Feedback (was Activity) | `(app)/feedback` | removed by [MESITA-6254](https://linear.app/canzeco/issue/MESITA-6254) | Everything guests send, newest first | [MESITA-5738](https://linear.app/canzeco/issue/MESITA-5738) |
| `/billing-test` | Ping (Activity) | `(app)/billing-test` | page | Runs every probe; the Apify scrapers' runs and cost | [MESITA-5742](https://linear.app/canzeco/issue/MESITA-5742) |
| `/cost` | Cost (Activity) | `(app)/cost` | page | US dollars per place after Google's free cap | [MESITA-5742](https://linear.app/canzeco/issue/MESITA-5742) |
| `/account` | Account (rail foot) | `(app)/account` | page | The signed-in operator and sign-out | [MESITA-5676](https://linear.app/canzeco/issue/MESITA-5676) |
| `/brand` | none (unlisted) | `(app)/brand` | page, no pass | The brand guidelines page (§B), drawn from the generated tokens: the reference every pass reads, changed only through `brand.json` | none |
| `/adea-config/[[...slug]]` | — | — | removed | answers 404 ([MESITA-5759](https://linear.app/canzeco/issue/MESITA-5759)) | none |
| `/db-config/[[...slug]]` | — | — | removed | answers 404 ([MESITA-5759](https://linear.app/canzeco/issue/MESITA-5759)) | none |
| `/enricher-config` | — | `(app)/enricher-config` | redirect | to Creation | none |
| `/enricher-config/[...slug]` | — | `(app)/enricher-config/[...slug]` | redirect | to Creation | none |
| `/enricher-config/enrichment` | — | `(app)/enricher-config/enrichment` | redirect | to Updation | none |
| `/enricher-config/updating` | — | `(app)/enricher-config/updating` | redirect | to Updation | none |
| `/general-config` | — | `(app)/general-config` | redirect | to `/models-config` | none |
| `/manage-multiple/[...slug]` | — | `(app)/manage-multiple/[...slug]` | redirect | to `/manage-multiple` | none |
| `/payments-config/credits-limit` | — | `(app)/payments-config/credits-limit` | redirect | to `/credit-lines?tab=all` | none |
| `/sourcing-config` | — | — | removed | answers 404 ([MESITA-5759](https://linear.app/canzeco/issue/MESITA-5759)) | none |
| `/sourcing-config/[...slug]` | — | — | removed | answers 404 ([MESITA-5759](https://linear.app/canzeco/issue/MESITA-5759)) | none |

The admin pages Genesis adds (People › Verifications, System › Notifications, People › Referrals) (`(app)/verifications/`, `(app)/notifications/`, `(app)/partners/`) share one pass, [MESITA-5751](https://linear.app/canzeco/issue/MESITA-5751); its line is in §F4.

**Business Console** — directories under `apps/web-business/src/app/`; a place's pages are `PLACE_TABS` in `src/lib/routes.ts`, at `/places/[id]/&lt;tab&gt;`.

| Path | Label | Directory | Kind | Purpose | Pass |
| --- | --- | --- | --- | --- | --- |
| `/` | Sign-in (no menu) | `page.tsx` | page | Google sign-in for owners and their teams | [MESITA-5769](https://linear.app/canzeco/issue/MESITA-5769) |
| `/auth/post-signin` | — | `auth/post-signin` | redirect | Sends a fresh session to its one place, a deep link, or Places | none |
| `/places` | Places | `(console)/places` | page | The place switcher: the selected place, yours, and every other place to find and claim | [MESITA-5769](https://linear.app/canzeco/issue/MESITA-5769) |
| `/claim/[placeId]` | Claim your place | `(console)/claim/[placeId]` | page | Claim one place; an owner goes straight to the place | [MESITA-5769](https://linear.app/canzeco/issue/MESITA-5769) |
| `/add` | Add a place | `(console)/add` | page | Find a place you don't run yet on Mesita or Google Maps; Claim, or Add and claim, opens the claim (MESITA-6273) | none |
| `/account` | Account | `(console)/account` | page | Your Google account and sign-out | [MESITA-5774](https://linear.app/canzeco/issue/MESITA-5774) |
| `/places/[id]/views` | Views | `(console)/places/[id]/views` | page | Who saw your place online | [MESITA-5779](https://linear.app/canzeco/issue/MESITA-5779) |
| `/places/[id]/visits` | Visits | `(console)/places/[id]/visits` | page | Every bill at your place and how it was paid | [MESITA-5781](https://linear.app/canzeco/issue/MESITA-5781) |
| `/places/[id]/vouchers` | Vouchers | `(console)/places/[id]/vouchers` | page | Prepayments guests bought here | [MESITA-5787](https://linear.app/canzeco/issue/MESITA-5787) |
| `/places/[id]/gifts` | Gifts | `(console)/places/[id]/gifts` | page | Credit a guest sent a friend | [MESITA-5787](https://linear.app/canzeco/issue/MESITA-5787) |
| `/places/[id]/money` | Card payments | `(console)/places/[id]/money` | page | Card payments through Stripe | [MESITA-5789](https://linear.app/canzeco/issue/MESITA-5789) |
| `/places/[id]/payouts` | Payouts | `(console)/places/[id]/payouts` | page | Money Stripe sent to the place's bank | [MESITA-5789](https://linear.app/canzeco/issue/MESITA-5789) |
| `/places/[id]/credits` | (redirect) | `(console)/places/[id]/credits` | redirect | To `/places/[id]/payments#credits-account` since MESITA-6275 | [MESITA-6275](https://linear.app/canzeco/issue/MESITA-6275) |
| `/places/[id]/customers` | Customers | `(console)/places/[id]/customers` | page | Guests who saved, visited or hold credit here | [MESITA-5776](https://linear.app/canzeco/issue/MESITA-5776) |
| `/places/[id]/profile` | Profile | `(console)/places/[id]/profile` | page | What guests read about the place: the editor, its preview, Google reviews | [MESITA-5791](https://linear.app/canzeco/issue/MESITA-5791) |
| `/places/[id]/premier` | Premier | `(console)/places/[id]/premier` | page | Ad spots on Home and the Map, marked Promoted (MESITA-6389): the plan and its price | [MESITA-5792](https://linear.app/canzeco/issue/MESITA-5792) |
| `/places/[id]/onboard` | Onboard (redirects to Payments since MESITA-6353; Payments' first view is `payments/OnboardingView.tsx`) | `(console)/places/[id]/onboard` | redirect | Payments' first view: How it works, then Stripe, the Credit Account, the first credit line | [MESITA-5770](https://linear.app/canzeco/issue/MESITA-5770) |
| `/places/[id]/payments` | Payments | `(console)/places/[id]/payments` | page | Stripe, the Credit card (agreement and credit lines), Buy Credits and Pay Bill: Offers and Credit in one page since MESITA-6275 | [MESITA-5795](https://linear.app/canzeco/issue/MESITA-5795) (a redesign, not only a pass), [MESITA-6275](https://linear.app/canzeco/issue/MESITA-6275) |
| `/places/[id]/general` | General | `(console)/places/[id]/general` | page | Reservations and Settings, as sections of one page | [MESITA-5805](https://linear.app/canzeco/issue/MESITA-5805) |
| `/places/[id]/all` | All | `(console)/places/[id]/all` | page | Every Mesita Suite product, current and coming | [MESITA-5807](https://linear.app/canzeco/issue/MESITA-5807) |
| `/places/[id]/admin` | Admin (Mesita staff only) | `(console)/places/[id]/admin` | page | Staff tools for one place | [MESITA-5807](https://linear.app/canzeco/issue/MESITA-5807) |
| `/places/[id]/reservations` | Reservations (a General section) | `(console)/places/[id]/reservations` | redirect | to `general#reservations` | none |
| `/places/[id]/settings` | Settings (a General section) | `(console)/places/[id]/settings` | redirect | to `general#settings` | none |
| `/places/[id]/reviews` | — | `(console)/places/[id]/reviews` | redirect | to `profile#reviews` | none |

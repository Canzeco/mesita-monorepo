# The console pages

Every `page.tsx` under `apps/web-admin/src/app` and `apps/web-business/src/app`, with its menu label, directory and one line of purpose: 29 `page.tsx` files in Admin (27 pages, `/brand`, 1 redirect) and 28 in Business (20 pages, 8 redirects); a redirect that lives in `next.config.ts` has a row too. A **page** draws a screen; a **redirect** only sends the visitor elsewhere. This is a map for finding a page's directory; the menus themselves are code and win on any difference (Admin: the arrays in `components/Sidebar.tsx` and each route's `nav.ts`; Business: `PLACE_TABS` in `src/lib/routes.ts`, the rows in `components/shell/BusinessShell.tsx` and the labels in `components/shell/place-tab-meta.ts`). A route added later joins its table in the PR that adds it. What each page does in detail is [Admins](../admins/README.md) and [Business app](../business-app/README.md).

## Admin

Directories under `apps/web-admin/src/app/`. The rail groups are Objects, Settings, Revisions, Activity, Analysis and Database, with Account at the foot. A feature flag has no page: it changes by a migration on `app_config.feature_flags`.

| Path | Label (group) | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no rail) | `page.tsx` | page | Google sign-in for Mesita staff; a signed-in admin goes on to the console |
| `/manage-multiple` | Multiple Places (Objects) | `(app)/manage-multiple` | page | Work on many places at once: one list (On Mesita, On Google, Paste IDs) and one action bar |
| `/manage-single` | Single Place (Objects) | `(app)/manage-single` | page | Find one place by name or Google Place ID; it opens in Business's Admin tab |
| `/manage-reservations` | Reservations (Activity) | `(app)/manage-reservations` | page | Every reservation ticket, newest first, with its calls |
| `/credit-lines` | Commerce (Revisions, with a count) | `(app)/credit-lines` | page | Credit line requests, live lines and history: approve, reject, end |
| `/consumers` | Consumers (Objects) | `(app)/consumers` | page | Every guest on Mesita, newest first |
| `/managers` | Managers (Objects) | `(app)/managers` | page | Everyone who runs a place on Mesita Business, one block per person |
| `/verifications` | Verifications (Revisions, with a count) | `(app)/verifications` | page | Requests to run a place, waiting on Mesita |
| `/reports` | Reports (Revisions, with a count) | `(app)/reports` | page | What guests and places report to Mesita, waiting for staff's answer |
| `/admin-config` | Admins (Objects) | `(app)/admin-config` | page | The super-admin allowlist: add or remove a person by email |
| `/families` | Places › Categories (Settings) | `(app)/families` | page | Which Google categories are allowed on Mesita |
| `/enricher-config/creation` | Places › Creation (Settings) | `(app)/enricher-config/creation` | page | The Create function: its steps and their settings |
| `/enricher-config/uprich` | Places › Updation (Settings) | `(app)/enricher-config/uprich` | page | Fast Update, Deep Update and Rebuild on one page |
| `/edition-config` | Places › Edition (Settings) | `(app)/edition-config` | page | The rules for what a person changes by hand: safety checks on uploaded photos and typed text, the kinds they refuse, the limits |
| `/filters-config` | Discovery (Settings) | `(app)/filters-config` | page | Discovery's lanes and feeds: the numbers in each score |
| `/memo-config` | none (unlisted while Memo chat is off) | `(app)/memo-config` | page | The chat agent's voice and its search |
| `/reservations-config` | Reservations (Settings) | `(app)/reservations-config` | page | The Reservationist's settings: the stop switch for outbound calls, test mode, retries |
| `/payments` | Prices (Settings) | `(app)/payments` | page | Every price on the platform and the money rules |
| `/manage-database` | Reset (Database) | `(app)/manage-database` | page | Delete one guest or one place, or reset the database |
| `/notifications` | Notifications (Settings) | `(app)/notifications` | page | The push switches |
| `/security` | Limits (Settings) | `(app)/security` | page | The abuse limits and their hits |
| `/logs` | Logs (Activity) | `(app)/logs` | page | What needs a person, then the activity feed |
| `/tickets` | Tickets (Activity) | `(app)/tickets` | page | Two tabs: sales and money issues, refunds |
| `/billing-test` | Ping (Analysis) | `(app)/billing-test` | page | Runs every vendor probe; the Apify scrapers' runs and cost |
| `/cost` | Cost (Analysis) | `(app)/cost` | page | US dollars per place after Google's free cap, and what a reservation call costs |
| `/account` | Account (rail foot) | `(app)/account` | page | The signed-in operator and sign-out |
| `/brand` | none (unlisted) | `(app)/brand` | page | The brand guidelines page, drawn from the generated tokens ([the brand system](../brand/system.md)) |
| `/enricher-config` | — | `(app)/enricher-config` | redirect | to Creation |
| `/payments-config/credits-limit` | — | `next.config.ts` | redirect | to `/credit-lines?tab=all` |
| `/payments-config`, `/pricing` | — | `next.config.ts` | redirect | to `/payments` |
| `/money-issues` | — | `next.config.ts` | redirect | to `/tickets#money-issues` |
| `/payouts/refunds` | — | `next.config.ts` | redirect | to `/tickets?tab=refunds` |
| `/logs?tab=sales`, `/logs?tab=refunds` | — | `next.config.ts` | redirect | to `/tickets` and its Refunds tab |
| `/central` | — | `next.config.ts` | redirect | to `/manage-multiple` |
| `/filters-config/<old subpage>` | — | `next.config.ts` | redirect | to `/filters-config` |

## Mesita Business

Directories under `apps/web-business/src/app/`. A place's pages live at `/places/[id]/<tab>`; Activity is one menu row and one page whose sub-pages live at `/places/[id]/activity/<tab>`, and each other row is one page ([the console kits](console-kits.md#the-frame)). Every place page asks the server for access, and a stranger gets 404.

| Path | Label (group) | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no menu) | `page.tsx` | page | Google sign-in for owners and their teams |
| `/auth/post-signin` | — | `auth/post-signin` | redirect | Sends a fresh session to its one place, a deep link, or Places |
| `/places` | Places (the place card opens it) | `(console)/places` | page | The place switcher: the selected place, yours, and every other place to find and claim |
| `/claim/[placeId]` | Claim your place | `(console)/claim/[placeId]` | page | Claim one place; an owner goes straight to the place |
| `/join/[id]` | — | `(console)/join/[id]` | page | The link in a team invite email: joins and goes to the place, or says which email the invite was for, or that it ended |
| `/add` | — | `(console)/add` | redirect | To the search on `/places`: find a place you don't run yet on Mesita or Google Maps; Claim, or Add and claim |
| `/account` | Account (menu foot) | `(console)/account` | page | Your Google account, language and sign-out |
| `/places/[id]/activity/customers` | Activity › Customers | `(console)/places/[id]/activity/customers` | page | Guests who saved, visited or hold credit here |
| `/places/[id]/activity/views` | Activity › Views | `(console)/places/[id]/activity/views` | page | Who saw your place online |
| `/places/[id]/activity/likes` | Activity › Likes | `(console)/places/[id]/activity/likes` | page | Who liked your place |
| `/places/[id]/activity/visits` | Activity › Visits | `(console)/places/[id]/activity/visits` | page | Every bill at your place and how it was paid |
| `/places/[id]/activity/vouchers` | Activity › Vouchers | `(console)/places/[id]/activity/vouchers` | page | Prepayments guests bought here |
| `/places/[id]/bids` | Bids (first row) | `(console)/places/[id]/bids` | page | Guests' bids for credits sent to this place, and Accept; 404 while the `bids` flag is off |
| `/places/[id]/activity/past-bids` | Activity › Bids | `(console)/places/[id]/activity/past-bids` | page | Every bid sent here and what the accepted ones brought in, by period; 404 while the `bids` flag is off |
| `/places/[id]/activity/gifts` | Activity › Gifts | `(console)/places/[id]/activity/gifts` | page | Credit a guest sent a friend |
| `/places/[id]/activity/payouts` | Activity › Payouts | `(console)/places/[id]/activity/payouts` | page | Money Stripe sent to the place's bank |
| `/places/[id]/activity/money` | Activity › Card payments (no pill; from Customers) | `(console)/places/[id]/activity/money` | page | Card payments through Stripe |
| `/places/[id]/profile` | Profile | `(console)/places/[id]/profile` | page | What guests read about the place: the editor, its preview, Google reviews |
| `/places/[id]/premier` | Premier | `(console)/places/[id]/premier` | page | Ad spots on Home and the Map, with a Premier tag: the plan and its price |
| `/places/[id]/payments` | Commerce | `(console)/places/[id]/payments` | page | Stripe, the Credit Account and its credit lines, Buy Credits, Pay Bill and Bids; until the place is onboarded it shows the onboarding (`payments/OnboardingView.tsx`) |
| `/places/[id]/payments/[view]` | Commerce › Account · Payments, and Terminate | `(console)/places/[id]/payments/[view]` | page | The steps, then the accounts; what guests can pay; ending the account |
| `/places/[id]/general` | General | `(console)/places/[id]/general` | page | Reservations, Visibility, Team and Leave place |
| `/places/[id]/admin` | Admin (menu, Mesita staff only) | `(console)/places/[id]/admin` | page | Staff tools for one place; 404 for anyone else |
| `/places/[id]/all` | — | `next.config.ts` | redirect | to `general`; the page is gone (MESITA-7236) |
| `/places/[id]/onboard` | — | `(console)/places/[id]/onboard` | redirect | to Commerce |
| `/places/[id]/credits` | — | `(console)/places/[id]/credits` | redirect | to `payments/setup#credits-account` |
| `/places/[id]/reservations` | — | `(console)/places/[id]/reservations` | redirect | to `general#reservations` |
| `/places/[id]/settings` | — | `(console)/places/[id]/settings` | redirect | to `general#settings` |
| `/places/[id]/reviews` | — | `(console)/places/[id]/reviews` | redirect | to `profile#reviews` |
| `/places/[id]/inbox` | — | `(console)/places/[id]/inbox` | redirect | to the place's first page, for old links |

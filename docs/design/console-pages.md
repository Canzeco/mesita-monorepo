# The console pages

Every `page.tsx` under `apps/web-admin/src/app` and `apps/web-business/src/app`, with its menu label, directory and one line of purpose: 34 `page.tsx` files in Admin (33 pages and `/brand`) and 28 in Business (20 pages, 8 redirects); a redirect that lives in `next.config.ts` has a row too. A **page** draws a screen; a **redirect** only sends the visitor elsewhere. This is a map for finding a page's directory; the menus themselves are code and win on any difference (Admin: the arrays in `components/Sidebar.tsx` and each route's `nav.ts`; Business: `PLACE_TABS` in `src/lib/routes.ts`, the rows in `components/shell/BusinessShell.tsx` and the labels in `components/shell/place-tab-meta.ts`). A route added later joins its table in the PR that adds it. What each page does in detail is [Admins](../admins/README.md) and [Business app](../business-app/README.md).

## Admin

Directories under `apps/web-admin/src/app/`. The rail groups are Objects, Settings, Revisions, Activity and Analysis, with Account at the foot. A feature flag has no page: it changes by a migration on `app_config.feature_flags`.

| Path | Label (group) | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no rail) | `page.tsx` | page | Google sign-in for Mesita staff; a signed-in admin goes on to the console |
| `/manage-multiple` | Multiple Places (Objects) | `(app)/manage-multiple` | page | Work on many places at once: Google Search, Mesita Search (Select all), and Actions on a box of Google Place IDs |
| `/manage-single` | Places (Objects) | `(app)/manage-single` | page | Every place on Mesita; a name opens it in Business's Admin tab |
| `/manage-reservations` | — | `next.config.ts` | redirect | to `/tickets?tab=reservations` |
| `/credit-lines` | Approvals (Revisions, with a count) | `(app)/credit-lines` | page | Balance limit requests in one table: approve, reject, grant; places and closures |
| `/consumers` | Consumers (Objects) | `(app)/consumers` | page | Every guest on Mesita, newest first |
| `/partner-accounts` | Partners (Objects) | `(app)/partner-accounts` | page | One row per place with a Partner account or a Stripe account: its state, what Stripe asks for, its earlier accounts |
| `/commerces`, `/stripes` | — | `next.config.ts` | redirect | to `/partner-accounts` |
| `/capabilities` | — | `next.config.ts` | redirect | to `/manage-multiple` |
| `/managers` | Managers (Objects) | `(app)/managers` | page | Everyone who runs a place on Mesita Business, one row per place |
| `/verifications` | Verifications (Revisions, with a count) | `(app)/verifications` | page | Requests to run a place, waiting and decided, in one table |
| `/refunds` | Refunds (Revisions) | `(app)/refunds` | page | What Mesita has to pay consumers whose place closed its Partner account |
| `/reports` | Reports (Revisions) | `(app)/reports` | page | What consumers and places report to Mesita, one list |
| `/admin-config` | Admins (Objects) | `(app)/admin-config` | page | The super-admin allowlist: add or remove a person by email |
| `/families` | Places (Settings) | `(app)/families` | page | Categories, Creation, Updation and Edition as four sections with one Save; `/enricher-config/*` and `/edition-config` forward here |
| `/filters-config` | Discovery (Settings) | `(app)/filters-config` | page | Discovery's feed table, the Map, the search bars and Social |
| `/memo-config` | none (unlisted while Memo chat is off) | `(app)/memo-config` | page | The chat agent's voice and its search |
| `/reservations-config` | Reservations (Settings) | `(app)/reservations-config` | page | Who Mesita calls and the stop, the tries, the limits |
| `/payments` | Pricing (Settings) | `(app)/payments` | page | Every price on the platform and the money rules |
| `/manage-database` | Database (Objects) | `(app)/manage-database` | page | Reset the database |
| `/security` | Etcetera (Settings) | `(app)/security` | page | Settings with no page of their own: the feature flags, read-only |
| `/limits` | Limits (Settings) | `(app)/limits` | page | Every rate limit, its number and its switch |
| `/logs` | none (unlisted since MESITA-7412) | `(app)/logs` | page | The raw activity feed |
| `/tickets` | Tickets (Activity) | `(app)/tickets` | page | Every place's clicks, likes, visits, reservations, vouchers, gifts and payouts, a tab each |
| `/issues` | none (unlisted since MESITA-7448) | `(app)/issues` | page | What only a person can put right: stuck money, disputes, dead calls, Google IDs |
| `/sales` | Sales (Activity) | `(app)/sales` | page | Every entry in Stripe, Mesita's and each place's, and the way into Stripe |
| `/bids` | Bids (Activity) | `(app)/bids` | page | Every bid, where it went, each place's answer and who took it |
| `/trends` | Trends (Analysis) | `(app)/trends` | page | Vouchers by week, the Pay Bill offer, places added, the funnels |
| `/billing-test` | Ping (Analysis) | `(app)/billing-test` | page | Runs every vendor probe; the Apify scrapers' runs and cost |
| `/cost` | Cost (Analysis) | `(app)/cost` | page | US dollars per place after Google's free cap, and what a reservation call costs |
| `/account` | Account (rail foot) | `(app)/account` | page | The signed-in operator and sign-out |
| `/brand` | none (unlisted) | `(app)/brand` | page | The brand guidelines page, drawn from the generated tokens ([the brand system](../brand/system.md)) |
| `/enricher-config` | — | `(app)/enricher-config` | redirect | to Creation |
| `/payments-config/credits-limit` | — | `next.config.ts` | redirect | to `/credit-lines?tab=all` |
| `/payments-config`, `/pricing` | — | `next.config.ts` | redirect | to `/payments` |
| `/money-issues` | — | `next.config.ts` | redirect | to `/issues#money-issues` |
| `/payouts/refunds`, `/issues?tab=refunds`, `/tickets?tab=refunds` | — | `next.config.ts` | redirect | to `/refunds` |
| `/tickets?ticket=`, `/sales?ticket=` | — | `next.config.ts` | redirect | to `/tickets?tab=vouchers&ticket=` |
| `/logs?tab=sales`, `/logs?tab=refunds` | — | `next.config.ts` | redirect | to `/sales` and `/refunds` |
| `/central` | — | `next.config.ts` | redirect | to `/manage-multiple` |
| `/filters-config/<old subpage>` | — | `next.config.ts` | redirect | to `/filters-config` |

## Mesita Business

Directories under `apps/web-business/src/app/`. A place's pages live at `/places/[id]/<tab>`; Activity is one menu row and one page whose sub-pages live at `/places/[id]/activity/<tab>`, and each other row is one page ([the console kits](console-kits.md#the-frame)). Every place page asks the server for access, and a stranger gets 404.

| Path | Label (group) | Directory | Kind | Purpose |
| --- | --- | --- | --- | --- |
| `/` | Sign-in (no menu) | `page.tsx` | page | Google sign-in for owners and their teams |
| `/auth/post-signin` | — | `auth/post-signin` | redirect | Sends a fresh session to its one place, a deep link, or Places |
| `/places` | Places (the menu's top button) | `(console)/places` | page | The places you run: offers to you, requests to join, your places with Transfer and Remove, Add a place (MESITA-7554) |
| `/claim/[placeId]` | Claim your place | `(console)/claim/[placeId]` | page | Claim one place; an owner goes straight to the place |
| `/join/[id]` | — | `(console)/join/[id]` | page | The link in a team invite email: joins and goes to the place, or says which email the invite was for, or that it ended |
| `/add` | — | `(console)/add` | redirect | To the search on `/places`: find a place you don't run yet on Mesita or Google Maps; Claim, or Add and claim |
| `/account` | Account (the menu's row at the foot) | `(console)/account` | page | Your Google account, language and sign-out |
| `/places/[id]/activity/customers` | Activity › Customers | `(console)/places/[id]/activity/customers` | page | Guests who saved, visited or hold credit here |
| `/places/[id]/activity/views` | Activity › Views | `(console)/places/[id]/activity/views` | page | How many saw the place, who opened it and who liked it |
| `/places/[id]/activity/likes` | redirect | `(console)/places/[id]/activity/likes` | redirect | To the Likes list of Views |
| `/places/[id]/activity/bookings` | Activity › Reservations | `(console)/places/[id]/activity/bookings` | page | Tables guests booked here through Mesita |
| `/places/[id]/activity/rewards` | — | `next.config.ts` | redirect | to `activity/bills` |
| `/places/[id]/rewards`, `/rewards/*` | — | `next.config.ts` | redirect | `/rewards/qr` to `payments/qr`, the rest to `payments` |
| `/places/[id]/activity/bills` | Activity › Bills | `(console)/places/[id]/activity/bills` | page | Every bill at your place and how it was paid |
| `/places/[id]/activity/vouchers` | Activity › Vouchers | `(console)/places/[id]/activity/vouchers` | page | Vouchers guests bought here |
| `/places/[id]/activity/past-bids` | Activity › Bids | `(console)/places/[id]/activity/past-bids` | page | Redirects to Vouchers, which shows every bid sent here and what the accepted ones brought in, by period; the live bids and Accept only with the `bids` flag on (off today) |
| `/places/[id]/activity/gifts` | Activity › Gifts | `(console)/places/[id]/activity/gifts` | page | Credit a guest sent a friend |
| `/places/[id]/activity/payouts` | Activity › Payouts | `(console)/places/[id]/activity/payouts` | page | Money Stripe sent to the place's bank |
| `/places/[id]/activity/money` | Activity › Card payments (no pill; from Customers) | `(console)/places/[id]/activity/money` | page | Card payments through Stripe |
| `/places/[id]/profile` | Profile | `(console)/places/[id]/profile` | page | What guests read about the place: the editor, its preview, Google reviews |
| `/places/[id]/premier` | Premier | `(console)/places/[id]/premier` | page | Ad spots on Home and the Map, with a Premier tag: the plan and its price |
| `/places/[id]/payments` | Partner | `(console)/places/[id]/payments` | page | Stripe, the Partner account and its balance limit, Buy Credits and Pay Bill (and Bids with its flag, off today); until the place is onboarded it shows the onboarding (`payments/OnboardingView.tsx`) |
| `/places/[id]/payments/[view]` | Partner › Account · Prepaid Vouchers · Capital · QR | `(console)/places/[id]/payments/[view]` | page | The steps, then the accounts; what guests can buy; Growth capacity, or that Mesita Capital isn't available yet; the sheet with the place's QR |
| `/places/[id]/card` | Partner › Card | `(console)/places/[id]/card` | page | The place's own card, not available yet |
| `/places/[id]/payments/google` | Google | `(console)/places/[id]/payments/google` | page | Coming soon, at every place |
| `/places/[id]/developers` | Developers | `(console)/places/[id]/developers` | page | Coming soon: Mesita's MCP and API |
| `/places/[id]/general` | — | `next.config.ts` | redirect | to `profile#reservations`; the page is gone (MESITA-7443) |
| `/places/[id]/admin` | Admin (menu, Mesita staff only) | `(console)/places/[id]/admin` | page | Staff tools for one place; 404 for anyone else |
| `/places/[id]/all` | — | `next.config.ts` | redirect | to `profile`; the page is gone (MESITA-7236) |
| `/places/[id]/onboard` | — | `(console)/places/[id]/onboard` | redirect | to Payments |
| `/places/[id]/credits` | — | `(console)/places/[id]/credits` | redirect | to `payments/setup#credits-account` |
| `/places/[id]/reservations` | — | `next.config.ts` | redirect | to `profile#reservations` |
| `/places/[id]/settings/[view]` | Settings › Team · Place | `(console)/places/[id]/settings/[view]` | page | The place's team, and Leave this place for an editor or a viewer; for its owner, Transfer this place, Partner account, Terminate account and Remove this place (MESITA-7660, MESITA-7696) |
| `/places/[id]/settings/terminate` | Settings › Place › Terminate account | `(console)/places/[id]/settings/terminate` | page | Its owner's: how ending the Partner account works, and the button (MESITA-7751) |
| `/places/[id]/settings`, `/places/[id]/team` | — | `next.config.ts` | redirect | to `settings/team` |
| `/places/[id]/reviews` | — | `(console)/places/[id]/reviews` | redirect | to `profile#reviews` |
| `/places/[id]/inbox` | — | `(console)/places/[id]/inbox` | redirect | to the place's first page, for old links |

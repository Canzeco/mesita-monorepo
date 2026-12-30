# Business app

Mesita Business is where a restaurant's own people run their place on Mesita. It has two faces that do the same things: the web console `apps/web-business` at business.mesita.ai, and the phone app Mesita Business in `apps/mobile`, its twin. The phone app is [paused](../mobile-app/business-app-later.md) (Pato, 2026-12-29, MESITA-8132), so places use the website. Mesita Business is optional for a place; guests never see them. Everyone who uses them signs in with Google and is either the place's **owner**, one of its **editors**, or **Mesita staff**, who can open any place. Every page reads and writes through a `business-*` Edge Function, and each of those asks the server who you are at that place before it answers; hiding a menu row is never the lock.

**The owner's journey.** An owner signs in with Google, types the place's name as Google Maps writes it, and either claims the place Mesita already holds or adds it from Google in one tap. Then they prove it is theirs: a phone call to the place with a 6-digit code, or a person at Mesita checking by hand. Once the place is theirs, they look over its **Profile** (what guests see), then open **Partner** and walk its steps: accept the terms, connect Stripe, request capacity of US$1,000 or US$10,000, and wait for Mesita to approve it. Once the limit is live the place is onboarded: Partner › Prepaid Vouchers opens, the owner switches the vouchers on, and guests can buy credit at the place. From then on **Bids** shows the offers waiting now, and **Activity** shows who came, what they paid and what reached the bank; **Premier** sells the paid visibility plans; **Profile › Reservations** holds the table requests, and **Places** holds the places they own, with Transfer and Remove. Each place has its own team: its owner invites editors and viewers to that place only ([Managers](../managers/README.md)).

**Key words.** *Place* is a restaurant on Mesita. *Claim* is the request to run it; *verified* means the claim passed. *Owner* holds the one owner seat; *editors* help edit and work the floor; *viewers* only look. *Onboarded* means the place has held live Prepaid capacity. *Activity* is the one page of read-only record sub-pages (Monitor in the code).

## Map of every page

| Address | Page | Who | What it is |
|---|---|---|---|
| `/` | Sign-in | everyone | Sign in with Google or an email code, no landing (MESITA-6857, MESITA-7565) |
| `/places` | Places | signed in | The places you run: Offered to you, Requests, your places (In use, Switch, Leave), Add a place and its search, what waits ([Places](finding-and-adding-a-place.md#places)) |
| `/add` | Add a place | signed in | Redirects to the search on `/places` |
| `/claim/<id>` | Claim | signed in | Prove a place is yours |
| `/join/<id>` | Join a team | signed in | A team invite's link: joins and opens the place |
| `/account` | Account | signed in | Your email, Sign out, Settings with Language, Open Mesita |
| `/places/<id>/activity/customers` | Activity › Customers | owner, editors, staff | Every guest with money or a like at the place |
| `/places/<id>/activity/views` | Activity › Views | team | How often the place is seen, every open, like and share of the place |
| `/places/<id>/activity/likes` | redirect | team | To the Likes list of Views (MESITA-7474) |
| `/places/<id>/activity/bookings` | Activity › Reservations | team | Tables guests booked here through Mesita |
| `/places/<id>/activity/rewards` | redirects to Bills | team | MESITA-8036 |
| `/places/<id>/activity/bills` | Activity › Bills | team | Bills and how they were paid, then the card's stamps and rewards where Rewards is on; the old `/activity/visits` redirects here |
| `/places/<id>/activity/vouchers` | Activity › Vouchers | owner, editors, staff (viewers cannot Accept a bid) | The bids (flag `bids`): the live ones to answer, the four numbers and every ended bid; then the vouchers guests bought |
| `/places/<id>/activity/past-bids` | redirects to Vouchers | team | MESITA-8036; the old `/places/<id>/bids` lands there too |
| `/places/<id>/activity/advances` | Activity › Injections | owner, staff | What Mesita paid the place ahead (flag `special_vouchers`) |
| `/places/<id>/activity/gifts` | Activity › Gifts | owner, editors, staff | Credit guests sent to friends here |
| `/places/<id>/activity/payouts` | Activity › Payouts | owner, staff | Stripe payouts to the bank |
| `/places/<id>/activity/money` | Activity › Card payments | owner, staff | Stripe card charges (no pill; links reach it) |
| `/places/<id>/profile` | Profile | team | The place editor, Reservations and Preview |
| `/places/<id>/premier` | Premier | team | The Free and Premier plans |
| `/places/<id>/settings/team` | Settings › Team | team | The place's own team: owner, editors, viewers and open invites ([The team card](../managers/the-team-card.md)) |
| `/places/<id>/settings/place` | Settings › Place | owner | Transfer this place, Merchant account, Terminate account and Remove this place, one row each ([Joining, transferring, removing](../managers/joining-and-handing-over.md)) |
| `/places/<id>/payments/setup` | Partner › Account | team | The onboarding steps, then the accounts they opened; `/payments` alone opens this or Prepaid Vouchers, whichever the place needs |
| `/places/<id>/payments/manage` | Partner › Prepaid Vouchers | team | What guests can buy, and the bonus ([Payments](payments.md)) |
| `/places/<id>/payments/capital` | Partner › Capital | team | Growth capacity and its requests; "isn't available yet" until Mesita Capital opens |
| `/places/<id>/card` | Partner › Card | team | The place's own Mesita Business card: "isn't available yet" (capability `card`) |
| `/places/<id>/payments/google` | Google | team | Coming soon ([Google](google.md)) |
| `/places/<id>/developers` | Developers | team | Coming soon: the place in Claude and its own tools, with Mesita's MCP and API |
| `/places/<id>/admin` | Admin | staff | The place's staff page |

Activity is one menu row and one page; its sub-pages are the bar inside its header ([The page header](page-header.md)), and their old addresses one level up (`/places/<id>/customers` and the rest) redirect ([Activity](monitor.md#the-pages)). "Team" means the owner, editors, viewers and staff; each page's Edge Function refuses the rest ([Activity](monitor.md)). The money and growth systems these pages drive each have their own folder: [Managers](../managers/README.md) (the team), [Verifications](../verifications/README.md) (claim proofs), [Stripe Connect](../stripe-connect/README.md), [Capacity](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Bids](../bids/README.md), [Pay bill](../pay-bill/README.md), [Premier](../premier/README.md) and [Credits](../credits/README.md).

## Topics

- [The console](overview.md)
- [The page header](page-header.md)
- [Sign-in](sign-in.md)
- [Finding and adding a place](finding-and-adding-a-place.md)
- [Onboarding](onboarding.md)
- [Onboarding: the claim](onboarding-claim.md)
- [Onboarding: Payments](onboarding-payments.md)
- [Activity](monitor.md)
- [Views](views.md)
- [Profile](profile.md)
- [Payments](payments.md)
- [The colour of a place's card](card-colour.md)
- [Google](google.md)
- [Premier](premier.md)
- [Admin](admin.md)
- [Scores](scores.md)
- [Page notes: place and account pages](page-notes-place-and-account.md)
- [Page notes: money and guest pages](page-notes-money-and-guests.md)

## The menu

The web's side menu reads, in this order (Pato, 2026-12-30, MESITA-8162): **Activity · Profile · Premier · Partner · Google · Developers · Settings**, then **Admin** for Mesita staff. A row with sub-pages opens one page whose bar moves between them.

- **Activity**: Customers · Views · Reservations · Vouchers · Bills · Gifts · Injections · Payouts. Injections shows with its flag, `special_vouchers`. Bids live inside Vouchers and have no chip; the Activity row wears the count of live ones (MESITA-7738).
- **Profile**: Basics · Photos · Location · Hours · Links · Reviews · Reservations.
- **Premier**: one page, a one-time purchase of 365 days.
- **Partner**: Account · Prepaid Vouchers · Capital · Card. Everything about accepting prepayments. It is the menu's name only: a place is a **Mesita Partner** once it accepts prepayments, and no page says so before. Card is the place's own Mesita Business card, a physical card for its own money. It is not part of Capital, and it is not **Loyalty**, the digital card a guest holds. Card is in the bar only while its capability is on; with Payments off and Card on, the row opens Card.
- **Google** and **Developers**: Coming soon at every place, each with a quiet **Soon** pill and no bar. Developers has no key and no button.
- **Settings**: Team, and Place, which only the place's owner sees. There is no Billing.
- **Loyalty**, the guests' visits card ([The owner's side](../rewards/business-page.md)), is hidden behind the Rewards capability, off in production. On, or at a test place, its row sits right after Partner, with Preview · Stamps · QR.

**No address moved.** Partner's pages stay at `/payments/...` and `/card`, Google at `/payments/google`, Settings at `/settings/...`, and the code keeps its names (`payments`, `CommercePage.tsx`, the `commerce` catalog). New: `/payments/capital` and `/developers`. The words **Merchant account** and **Partner agreement** keep their places on the pages. Page names stay English in Spanish.

**The phone app** is paused and keeps the menu it had: Activity · Profile · Prepaid · Business · Card, with Premier and Settings inside Business. It shares the web's texts, so a phone build made before its menu changes would say "Partner" where its own row says Business: bring that menu over first.

## Hidden by Capabilities

`business-identity-get` answers `capabilities`, and the web and the phone draw nothing of a product that is off ([Capabilities](../admins/capabilities.md), MESITA-7700). **Payments off:** no Partner › Account, Prepaid Vouchers or Capital (the Partner row stays only for Card, if Card is on), no bills, vouchers, bids, advances, gifts, card payments or payouts under Activity, no money columns or figures on Customers (and none in its export), no Merchant account rows in Settings › Place. **Rewards off** (and not a test place): no Loyalty row or page and no Activity › Rewards. **Reservations off:** no Activity › Reservations and no reservations box on Profile. **Premier off:** no Premier row or page, and a claim offers no plan. **Card off**, as in production: no Card in Partner's bar and no page. **Google** and **Developers** ask for no capability: every place sees them. A hidden page's address answers not found (web) or opens Customers (phone). What states a debt that still exists stays: the credit guests hold, in the transfer, remove and closing dialogs.

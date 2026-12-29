# Business app

Mesita Business is where a restaurant's own people run their place on Mesita. It has two faces that do the same things: the web console `apps/web-business` at business.mesita.ai, and the phone app Mesita Business in `apps/mobile`, its twin. Both are in the MVP (Pato, 2026-12-21, MESITA-7577); the app is [catching up with the website](../mobile-app/business-app-later.md) and opens to places once it has, and a Business change lands on both (Rules §2). Both are optional for a place; guests never see them. Everyone who uses them signs in with Google and is either the place's **owner**, one of its **editors**, or **Mesita staff**, who can open any place. Every page reads and writes through a `business-*` Edge Function, and each of those asks the server who you are at that place before it answers; hiding a menu row is never the lock.

**The owner's journey.** An owner signs in with Google, types the place's name as Google Maps writes it, and either claims the place Mesita already holds or adds it from Google in one tap. Then they prove it is theirs: a phone call to the place with a 6-digit code, or a person at Mesita checking by hand. Once the place is theirs, they look over its **Profile** (what guests see), then open **Payments** and walk its steps: accept the terms, connect Stripe, request capacity of US$1,000 or US$10,000, and wait for Mesita to approve it. Once the limit is live the place is onboarded: Payments › Sell opens, the owner switches the vouchers on, and guests can buy credit at the place. From then on **Bids** shows the offers waiting now, and **Activity** shows who came, what they paid and what reached the bank; **Premier** sells the paid visibility plans; **Profile › Settings** holds reservations and visibility, and **Places** holds the places they own, with Transfer and Remove. Each place has its own team: its owner invites editors and viewers to that place only ([Managers](../managers/README.md)).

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
| `/places/<id>/activity/vouchers` | Activity › Prepayments | owner, editors, staff (viewers cannot Accept a bid) | The bids (flag `bids`): the live ones to answer, the four numbers and every ended bid; then the vouchers guests bought |
| `/places/<id>/activity/past-bids` | redirects to Vouchers | team | MESITA-8036; the old `/places/<id>/bids` lands there too |
| `/places/<id>/activity/advances` | Activity › Injections | owner, staff | What Mesita paid the place ahead (flag `special_vouchers`) |
| `/places/<id>/activity/gifts` | Activity › Gifts | owner, editors, staff | Credit guests sent to friends here |
| `/places/<id>/activity/payouts` | Activity › Payouts | owner, staff | Stripe payouts to the bank |
| `/places/<id>/activity/money` | Activity › Card payments | owner, staff | Stripe card charges (no pill; links reach it) |
| `/places/<id>/profile` | Profile | team | The place editor, Reservations and Preview |
| `/places/<id>/premier` | Premier | team | The Free and Premier plans |
| `/places/<id>/settings/team` | Settings › Team | team | The place's own team: owner, editors, viewers and open invites ([The team card](../managers/the-team-card.md)) |
| `/places/<id>/settings/place` | Settings › Place | owner | Transfer this place, Merchant account, Terminate account and Remove this place, one row each ([Joining, transferring, removing](../managers/joining-and-handing-over.md)) |
| `/places/<id>/payments` | Payments | team | Onboarding steps, then Stripe, credit and offers |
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
- [Prepaid › Google](google.md)
- [Premier](premier.md)
- [Admin](admin.md)
- [Scores](scores.md)
- [Page notes: place and account pages](page-notes-place-and-account.md)
- [Page notes: money and guest pages](page-notes-money-and-guests.md)

## The rail

The side menu reads, in this order, on the web and on the phone: **Activity · Profile · Prepaid · Business · Card**, then Admin for Mesita staff (Pato, 2026-12-27, MESITA-8091: Mesita sells only prepayments, so Offers reads Prepaid, and the visits card left it for a page of its own, Loyalty, which is hidden today). **Premier and Settings are inside Business** (Pato, 2026-12-26, MESITA-8037): they have no row, and Business's one bar reads Account · Premier · Team · Place, each only while its capability is on, Place its owner's alone. **Prepaid** is what the place sells ahead: on the web its bar reads Vouchers · Google (Pato, 2026-12-28, MESITA-8112), at `/payments/manage` and `/payments/google`; the phone has Vouchers alone, with no bar and no Google. It has a row while the Payments capability is on. **Loyalty** is the guests' visits card ([The owner's side](../rewards/business-page.md)), a page of its own behind the Rewards capability: while that is off, as it is in production, there is no row and no page; on, or at a test place, the row sits right under Prepaid and its bar is Preview · Stamps · QR. The page's name is Business on all of them, and the Business row lights on all of them; with Payments off it opens the first one that is on. Their addresses stay `/payments`, `/premier` and `/settings`. No address moved (MESITA-8087, MESITA-8091): they stay `/rewards`, `/payments` and `/card`, and so do the code's names. It is step 1 of [the new structure](../future/business-console.md). **Card** is the Mesita Business card, a physical card for the place's own money; **Loyalty** is the digital card a guest holds; **Prepaid** is what the place sells. Each row's line says so, so that nobody takes one for the other. Bids has no row: it is Activity's sub-page, and the Activity row wears the count of live bids (MESITA-7738). **Card** (`/card`, MESITA-7758) shows only while its capability is on, and its page says one thing: Card isn't available yet. It has no sign-up, no numbers and no Edge Function. **Business** is the page that read Commerce until MESITA-7711 and Payments until MESITA-8034, in English and in Spanish, as every page name; its one Payments sub-page is Account; Vouchers (Sell) and Google are the menu's Prepaid. The **Merchant account** and the **Merchant agreement** keep their names, and so do the code's names (`CommercePage.tsx`, the `commerce` catalog).

## Hidden by Capabilities

`business-identity-get` answers `capabilities`, and the web and the phone draw nothing of a product that is off ([Capabilities](../admins/capabilities.md), MESITA-7700). **Payments off:** no Business row or page, no bills, vouchers, bids, advances, gifts, card payments or payouts under Activity, no money columns or figures on Customers (and none in its export), no Business row in Settings. **Rewards off** (and not a test place): no Loyalty row or page and no Activity › Rewards. **Payments off** also takes the Prepaid row. **Reservations off:** no Activity › Reservations and no reservations box on Profile. **Premier off:** no Premier row or page, and a claim offers no plan. A hidden page's address answers not found (web) or opens Customers (phone). What states a debt that still exists stays: the credit guests hold, in the transfer, remove and closing dialogs.

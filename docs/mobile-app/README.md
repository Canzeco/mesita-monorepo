# Mobile app

**`apps/mobile` builds Mesita's three phone apps for iPhone and Android: Mesita, Mesita Mini and Mesita Business** ([The phone apps](two-apps.md)). Mesita is the guest app a person signs in to (the web signs a guest in only for a [visits card](../rewards/guest-page.md)): guests hold the cards of their places, buy credits, pay the bill at the table, send gifts and reserve; finding a new place is inside Me ([Mobile Discovery](mobile-discovery.md)). **Mesita Mini** is the same guest app with only the guest's own places, and ships first ([Mesita Mini](mesita-mini.md)). **Mesita Business** is a separate store app where an owner runs their place with the same pages as business.mesita.ai, [the website's twin](business-app-later.md), back in the MVP and catching up before it is released (MESITA-7577); all three share one account and one codebase. The browse-only guest web at mesita.ai is a separate app ([Guest web](../guest-web/README.md)).

The mental model: the app is a thin, careful client of one live backend. Every read and write goes to a Supabase Edge Function (`consumer-*` for the guest side, `business-*` for the Business side), never to the database. Amounts are always the server's numbers. The code is split in layers: route files under `consumer/src/app` (Mesita), `mini/src/app` (Mesita Mini) and `business/src/app` (Mesita Business) render screens from product folders under `shared/src/features`, which use a design system (`shared/src/components`, `shared/src/theme.ts`) and plumbing (`shared/src/lib`). Because an installed app cannot be redeployed with the backend, the app carries a **contract number** the server can refuse (`MOBILE_MIN_CONTRACT`), updates its JavaScript over the air with Expo Update, and reads every answer with tolerant schemas. Builds run in Expo's cloud; testers get TestFlight and Android APKs until store release 1.

Key words: a **gate** is the app-wide state (starting, update required, onboarding, open); a **member** is a signed-in account past onboarding; the **app** is Mesita, Mesita Mini or Mesita Business (its folder, `consumer/`, `mini/` or `business/`); the **contract** is the integer in `shared/src/lib/build.ts` sent as `x-mesita-contract`.

## The app at a glance

| Where | What the guest sees |
| --- | --- |
| **Wallet** tab (`/`) | The cards of the guest's own places in one stack, and Scan QR |
| **Buy** tab | The live bid, and Buy Credits at each of the guest's places (Bid is inside, where a place takes bids) |
| **Pay** tab | An open bill, the live bid, and Pay Bill at each of the guest's places |
| **Me** tab | The guest's card, the **Discovery** button, and nine tiles, three by three (Profile, Instagram, Liked, Reservations, Tickets, Notifications, Business, which opens Mesita Business, Feedback, Settings) |
| **Me › Discovery** | **Home**: the location box, Places · Social, the families row, one column of place cards. **Search**: a Google map with a search bar, family chips and a card rail |
| Over the tabs | Scan; the place screen and its Menu, Contact, Offers and Upgrade; Reserve; a reservation; a place's Credits, Buy, Send Gift; a person; Add a place; Location |
| Windows | Categories, Add card |
| Gate screens | Sign-in, Onboarding, Update required |
| **Mesita Mini**, its own app | Wallet · Buy · Pay · Me on a dark bottom bar: the Wallet of the guest's own places, Buy Credits and Pay Bill at one of them, Me; Scan, Add this card, the visits card; no bids, no discovery |
| **Mesita Business**, its own app (`/business`) | Sign in with Google or an email code; Places, Add, Claim, Join, Account; per place: Activity (Customers, Views, Likes, Reservations, Rewards, Bills, Vouchers, Bids, Funding, Gifts, Payouts, Card payments), Profile, Rewards, Payments, Card, Premier, Settings, Admin |

## Topics

- [The mobile app](overview.md)
- [Stack](stack.md)
- [How the code is organised](code-organisation.md)
- [Routing](routing.md)
- [Routing: who may open what](route-access.md)
- [Data](data.md)
- [Data: money](data-money.md)
- [Surviving a backend that changes daily](surviving-backend-changes.md)
- [Design system](design-system.md)
- [Design tokens](design-tokens.md)
- [Screen states](screen-states.md)
- [Native capabilities](native-capabilities.md)
- [Mobile Discovery](mobile-discovery.md)
- [Home, Search and the place cards](home-search-cards.md)
- [The place screen](place-screen.md)
- [Token parity: the phone's place screen against the web's](token-parity.md)
- [The money screens](buy-and-pay-screens.md)
- [The phone apps: Mesita, Mesita Mini and Mesita Business](two-apps.md)
- [Mesita Mini](mesita-mini.md)
- [Mesita Business on the phone: the website's twin, catching up](business-app-later.md)
- [The Business side: Mesita Business](business-side.md)
- [The Business side, page by page](business-pages.md)
- [Environments, builds, release](environments-builds-release.md)
- [The builder's loop](dev-loop.md)
- [The store listings](store-listing.md)
- [What the stores let the phone app sell](store-rules.md)

## Hidden by Capabilities

`consumer-profile-get` answers `capabilities` (`useCapabilities()`), and the place read answers `place.capabilities`; a product is drawn only when both say on ([Capabilities](../admins/capabilities.md), MESITA-7700). **Payments off:** the bar is Wallet · Me; no Buy, Bid or Gift Credits, new Pay Bill code or bonus button; `/buy`, `/pay`, `/wallet/send` and `/add-card` open the Wallet, but for an open bill and a gift; a place's card still opens. Tickets still open, with no button that starts another; Me shows the Tickets cell only while a bill or a bid is in flight, and the credits held as one line that opens nothing. **Reservations off:** no Reserve or Book again button; `/reserve` opens the Wallet. A table already booked stays on its card, its place and Me › Reservations. **Premier off:** no Premier pill, no Claim tile, no Upgrade row or page, but for a payment coming back from Stripe. The phone learns a change at its next profile read, and reads again when a door refuses (`features/auth/session.ts`).

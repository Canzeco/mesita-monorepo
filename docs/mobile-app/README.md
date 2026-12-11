# Mobile app

**Mesita's phone app is one Expo app for iPhone and Android, in `apps/mobile`.** It is the only guest app a person signs in to: guests find places, reserve, buy credits, pay the bill at the table and send gifts. The same install has a second side, **Mesita Business**, where an owner runs their place with the same pages as business.mesita.ai. The browse-only guest web at mesita.ai is a separate app ([Guest web](../guest-web/README.md)).

The mental model: the app is a thin, careful client of one live backend. Every read and write goes to a Supabase Edge Function (`consumer-*` for the guest side, `business-*` for the Business side), never to the database. Amounts are always the server's numbers. The code is split in layers: route files under `src/app` render screens from product folders under `src/features`, which use a design system (`src/components`, `src/theme.ts`) and plumbing (`src/lib`). Because an installed app cannot be redeployed with the backend, the app carries a **contract number** the server can refuse (`MOBILE_MIN_CONTRACT`), updates its JavaScript over the air with Expo Update, and reads every answer with tolerant schemas. Builds run in Expo's cloud; testers get TestFlight and Android APKs until store release 1.

Key words: a **gate** is the app-wide state (starting, update required, suspended, onboarding, open); a **member** is a signed-in account past onboarding; a **side** is Mesita or Mesita Business; the **contract** is the integer in `src/lib/build.ts` sent as `x-mesita-contract`.

## The app at a glance

| Where | What the guest sees |
| --- | --- |
| **Home** tab (`/`) | The location box, Nearby · Popular · Social, the families row, one column of place cards |
| **Search** tab | A full-screen Google map with a search bar, family chips and a card rail |
| **Pay** tab | Buy Credits, Pay Bill (and Bid Credits with the `bids` flag), Pending Tickets, Payment Method, Credits (Loyalty Cards) |
| **Bookings** tab | Calendar · Upcoming · Past (members only) |
| **Me** tab | The guest's card and eight tiles (Profile, Plan, Instagram, Phone, Notifications, Tickets, Liked, Settings), Referrals, Mesita Business. Signed out it is **Sign**, the phone sign-in |
| Over the tabs | The place screen and its Menu, Contact, Offers and Upgrade; Reserve; a reservation; a Loyalty Card, Buy, Send Gift; a person; Add a place |
| Windows | Categories, Location, Welcome |
| Gate screens | Sign-in, Onboarding, Update required, Suspended |
| **Mesita Business** (`/business`) | Places, Add, Claim, Account; per place: Customers, Views, Visits, Vouchers, Gifts, Payouts, Card payments, Profile, Premier, Payments, General, Bids, Admin |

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
- [Home, Search and the place cards](home-search-cards.md)
- [The place screen](place-screen.md)
- [Token parity: the phone's place screen against the web's](token-parity.md)
- [The money screens](buy-and-pay-screens.md)
- [Two sides: Mesita and Mesita Business](business-side.md)
- [The Business side, page by page](business-pages.md)
- [Environments, builds, release](environments-builds-release.md)
- [The builder's loop](dev-loop.md)
- [The store listings](store-listing.md)
- [What the stores let the phone app sell](store-rules.md)

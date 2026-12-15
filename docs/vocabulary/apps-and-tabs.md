# Apps and tabs

The apps by the names people use, and the tab and menu words inside each. How each app is built is in its own folder: [Mobile app](../mobile-app/README.md), [Business app](../business-app/README.md), [Admins](../admins/README.md), [Guest web](../guest-web/README.md).

- **Guest app** — `apps/mobile`, the phone app, the only guest app that signs in. A member sees four tabs, **Home · Search · Pay · Me**; a visitor sees **Create · Discover · Sign** (Discover is Home) (`src/app/(tabs)/_layout.tsx`).
  - **Home** — the places feed: three lenses, **Nearby · Popular · Social**, over a row of families ([Discovery](discovery.md)).
  - **Search** — the search bar (locate · the field · **Ask AI**), the map, and a chip row.
  - **Pay** — headed **Mesita**, with **Tickets** at its right. Tiles **Buy Credits** ("Prepay to Get Bonus") and **Pay Bill** ("Cash, Card, or Credits"), and **Bid Credits** ("Places compete") with the `bids` flag on; then the payment method and **Credits**, the guest's credit place by place. The route stays `/pay`.
  - **Tickets** — the guest's vouchers, bids, visits and gifts, one filter at a time (`/me/tickets`), opened from Pay or Me. Reservations are their own page, **Me › Reservations** (`/me/reservations`, MESITA-6959). There is no Bookings page.
  - **Me** — an ink profile card, then eight cells in pairs (`ME_TILES`): **Profile · Instagram**, **Liked · Notifications**, **Reservations · Tickets**, **Business · Settings**; under them one card, **Referrals**. Phone is a row inside Profile; Me › Plan (`/me/plan`) has no cell while Mesita One is off (`MESITA_ONE_ON`). Support (terms and privacy) is a group on Settings. [Consumers](../consumers/README.md).
  - **Business side** — the phone app's own Mesita Business, opened from Me's Business cell ([Mobile app](../mobile-app/README.md)).
- **Mesita Business** — `business.mesita.ai` (`apps/web-business`), the place's console, one place at a time, for owners and editors. Its side menu has two groups (`BusinessShell.tsx`, names in `place-tab-meta.ts`):
  - **Activity** — **Customers · Views · Visits · Vouchers · Bids · Gifts · Payouts** (Bids, the past bids, with the `bids` flag on; the live Bids page then also sits alone above both groups). **Card payments** (Stripe card charges) is a page at `/money`.
  - **Manage** — **Profile · Premier · Payments · General**, and **Admin** for Mesita staff only. Reservations, Settings and **All** (every module, current and future) sit under General; `/credits` and `/onboard` lead to Payments.
  Never "business console" in copy.
- **Admin console** — `admin.mesita.ai` (`apps/web-admin`, titled Mesita Admin), Mesita's own, for Mesita staff. [Admins](../admins/README.md).
- **Waiter page** — `service.mesita.ai` (`apps/web-service`, titled Mesita Service), opened by scanning a guest's QR ([Tickets and visits](tickets-and-visits.md)).
- **Guest web** — `mesita.ai` (`apps/web-landing`), browse-only, for visitors. From a wide screen up, a white side menu: **Discover** (Home and Search in one screen at `/`), then **Business** (Mesita Business's page, `/business`), **Referrals** and **Get the app** (each a modal). On a phone, a bottom bar: **Discover · App**. Add a place pays on Stripe Checkout with no sign-in; every other action sends the visitor to the phone app. [Guest web](../guest-web/README.md).
- **place screen** — the one screen every app renders for a place (`packages/place-profile`). Tabs **Overview · Reviews · Social · Menu**; actions **Reserve · Buy Credits · Bid Credits**, each shown only where it works.

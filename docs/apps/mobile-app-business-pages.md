# 13.1 The Business side, page by page

Part of [13. Two sides](mobile-app-business-side.md): what each Business page on the phone mirrors from `apps/web-business`, and the shared kit.

## Pages built

Each mirrors the web parts named. Monitor's shared parts are in `monitor/`: `MonitorPage`, `useMonitorList` (filters, Older, links, Export, live refresh), a cited port of `lib/monitor.ts`.

- **Export** (6360): `ExportButton`, 44pt, in the row under the title of every Monitor page: Customers, Views, Visits, Vouchers, Gifts, Card payments and, beside Open Stripe once the place has a Stripe account, Payouts (6551; the web's since MESITA-6549). `monitor/export.ts` is the web's `ExportButton` + `monitor-columns.ts` for the file: every page with the screen's filter, up to 5,000 rows, `no_analytics`, Guest name · Customer no. first, the web's columns in English, ISO-8601 dates in the place's time (Payouts: no guest columns; Bank · Started · Arrives · Amount (minor unit) · Currency · Status · Why it failed · Payout ID, read live from Stripe page by page), BOM, formula-safe cells, `mesita-<name>-YYYY-MM-DD.csv`. The phone writes it to the cache and opens the share sheet. The native modules are optional: a build without them draws no button.
- **Four numbers** (6549): each Monitor page's `StatGrid` holds the web's four numbers, two by two (Docs › [Monitor](business-app-monitor.md)); Vouchers' Guests paid carries "you got …" under it, and every table's Status is its last column. The table's title, count and "Showing N of M" are the web's only for now. **One card of rows** (6551): every Monitor list is the web's phone row below lg (`MonitorTable`'s `PhoneRows`, MESITA-6550), drawn by `monitor/phone-rows.tsx`: the face (28pt) and name with one grey line (the guest's #code and the When, joined; Payouts: "Started 9 Dec · arrives 11 Dec"); the main amount and the status box on the right (a card payment's status is a word); every other column a label-and-value line under the row, indented to the name, a "—" line left out. Each screen's `…Row` function places the web's `MONITOR_COLUMNS` the way their `phone` key does. Gifts read "Ana to Luis Mora" with both faces (an open link: a dashed empty face and "not taken yet"); Views put the action in its box and Instagram as a line. The sheet still says every field. `DataTable` is left to `/kit`.
- **Live refresh** (6360): `monitor/live.ts` `useLiveRefresh` on Customers, Visits, Vouchers, Gifts and Card payments (not Views and Payouts, as on the web). `useLivePlace` in `lib/realtime` joins `place:<id>` while the list is focused, the app is in front and the `realtime` flag is on; a burst of events re-reads the loaded pages once after 600 ms; rows a re-read added are tinted `colors.freshRow` for 4 s. Back on the page or in front, one re-read.

- Places, Account (6356): `PlacesBoard`, `AccountCard`, `LanguageRow`. Add a place, Claim (6358): `ClaimSearch`, `AddPlaceDialog`, `ClaimDialog`, `ClaimForm`, full-screen sheets.
- Customers (6359): `CustomersList`, `CustomersAnalyticsCard`.
- Visits, Card payments (6362): `VisitRows`, `VisitBreakdown`, the `payments` columns.
- Vouchers, Gifts (6364): their columns, `voucherTicket`'s sheet, off frame.
- Views (6366): `ViewsAnalytics`, `ViewsLog`.
- Payouts (6367): `PayoutsPage`, `Payouts`, `OpenStripeButton`.
- Profile (6368, 6370): `PlaceSection`, `PhotosCard`, `ProfilePictureCard`, `ReviewsSummary`, `PlaceSaveBar`; `profile/` holds the draft (kept across menu pages), the patch rule and its test. Preview opens the guest place screen.
- Premier (6372, 6553): `PremierPanel` minus Buy, Upgrade, Renew and Referral code; the web's "not available" line instead. The four numbers are a `StatGrid`, two by two; Free is white, Pro and Max the same dark card, two perks each, and the footnote sits under the cards. With `premier_subscriptions` on (6473) the subscription card too, with Turn off renewal only ([Premier subscription views](../discovery/premier-subscription-views.md)).
- Payments (6381, 6382, 6386): `PaymentsPanel`, `VoucherSplit`, `CreditsPanel`, `CreditDecisionNotice`; `payments/rules.ts` and `credit.ts` port the money rules. Not onboarded: `OnboardingView`.
- All products (6376): `ProductCatalog`, "Available now" (each opens its page; Reservations opens General) apart from "Coming" (no tap). Words `all.*`; no server read. Lucide stand-ins for Phosphor glyphs.
- General (6377): `ReservationsPanel`, `PlaceCard`, `TeamCard` (an `ownerAction` slot for Admin's Revoke), `LeavePlace`; the All products pill.
- Admin (6378, 6393): staff only, anyone else lands on Profile. The web's `AdminSection` order: `ScoresCard`, `StateCard` (Profile States), `PlaceStatesCard`, `SpecialActionsCard` (Enrich, Fast Update, Deep Update, Enable · Disable), `LinksFoundCard`, `FoursquareCard`, `VisitingHoursCard` (the Rush table), then Verification, `TeamCard` with Revoke, Vectors, Metadata. The state cards are `admin/state-cards.tsx` and `admin/rush-table.tsx`; Place States' rules are the generated `lib/place-states.ts`. Profile States' Enriching reads the live enrichment read, or the place row's `content_state` while it has not answered.

## The kit (MESITA-6350)

`src/components/`: `data-table`, `stat-grid`, `detail-sheet`, `split-bar`, `switch`, `text-area`, `read-field` (with `OpenLink`, `CopyButton`), `save-bar`, `filter-banner`, `older-button`, `badges` (with `GuestAvatar`), `two-tap-button`, `section-card`, `steps`, each its web twin. `/kit` draws them for `pnpm shot` in dev builds. Home's "Upgrade your place" opens `/business/add`.

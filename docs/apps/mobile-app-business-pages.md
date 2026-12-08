# 13.1 The Business side, page by page

Part of [13. Two sides](mobile-app-business-side.md): what each Business page on the phone mirrors from `apps/web-business`, and the shared kit.

## Pages built

Each mirrors the web parts named. Monitor's shared parts are in `monitor/`: `MonitorPage`, `useMonitorList` (filters, Older, links), a cited port of `lib/monitor.ts`. Export and live refresh: MESITA-6360.

- Places, Account (6356): `PlacesBoard`, `AccountCard`, `LanguageRow`. Add a place, Claim (6358): `ClaimSearch`, `AddPlaceDialog`, `ClaimDialog`, `ClaimForm`, full-screen sheets.
- Customers (6359): `CustomersList` phone rows, `CustomersAnalyticsCard`.
- Visits, Card payments (6362): `VisitRows`, `VisitBreakdown`, the `payments` table.
- Vouchers, Gifts (6364): tables, `voucherTicket`'s sheet, off frame.
- Views (6366): `ViewsAnalytics`, `ViewsLog`.
- Payouts (6367): `PayoutsPage`, `Payouts`, `OpenStripeButton`.
- Profile (6368, 6370): `PlaceSection`, `PhotosCard`, `ProfilePictureCard`, `ReviewsSummary`, `PlaceSaveBar`; `profile/` holds the draft (kept across menu pages), the patch rule and its test. Preview opens the guest place screen.
- Premier (6372): `PremierPanel` minus Buy, Upgrade, Renew and Referral code; the web's "not available" line instead.
- Payments (6381, 6382, 6386): `PaymentsPanel`, `VoucherSplit`, `CreditsPanel`, `CreditDecisionNotice`; `payments/rules.ts` and `credit.ts` port the money rules. Not onboarded: `OnboardingView`.
- All products (6376): `ProductCatalog`, "Available now" (each opens its page; Reservations opens General) apart from "Coming" (no tap). Words `all.*`; no server read. Lucide stand-ins for Phosphor glyphs.
- General (6377): `ReservationsPanel`, `PlaceCard`, `TeamCard` (an `ownerAction` slot for Admin's Revoke), `LeavePlace`; the All products pill.
- Admin (6378, 6393): staff only, anyone else lands on Profile. The web's `AdminSection` order: `ScoresCard`, `StateCard` (Profile States), `PlaceStatesCard`, `SpecialActionsCard` (Enrich, Fast Update, Deep Update, Enable · Disable), `LinksFoundCard`, `FoursquareCard`, `VisitingHoursCard` (the Rush table), then Verification, `TeamCard` with Revoke, Vectors, Metadata. The state cards are `admin/state-cards.tsx` and `admin/rush-table.tsx`; Place States' rules are the generated `lib/place-states.ts`. Profile States' Enriching reads the live enrichment read, or the place row's `content_state` while it has not answered.

## The kit (MESITA-6350)

`src/components/`: `data-table`, `stat-grid`, `detail-sheet`, `split-bar`, `switch`, `text-area`, `read-field` (with `OpenLink`, `CopyButton`), `save-bar`, `filter-banner`, `older-button`, `badges` (with `GuestAvatar`), `two-tap-button`, `section-card`, `steps`, each its web twin. `/kit` draws them for `pnpm shot` in dev builds. Home's "Upgrade your place" opens `/business/add`.

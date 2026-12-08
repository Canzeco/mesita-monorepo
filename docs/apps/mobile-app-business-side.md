# 13. Two sides: Mesita and Mesita Business (MESITA-6334, 2026-12-07)

Pato, 2026-12-07: the Business app moves into the phone app. `apps/mobile-consumer` becomes one app with two sides, **Mesita** (the guest's) and **Mesita Business** (a place's). A person switches inside the app; nothing reinstalls and no browser opens. business.mesita.ai (B2) keeps working until the phone reaches parity; retiring it is a later issue.

## The mirror rule

The Business side is a **functional twin** of `apps/web-business`: the same pages, the same boxes in the same order, the same fields and limits, the same words, the same states, the same Edge Functions and the same role and flag rules. Only a control changes, where the web's cannot exist on a phone (table below). The look is this app's design system (section 9: Inter, grey, monochrome), not the web's Fraunces titles or radii. A Business page is built by reading the web page's code on the day, not this page or B2, which lag the code.

## The two sides

- The guest side stays as it is. Business is one root screen above the guest tabs, `/business`; the bottom bar is covered.
- **Switch to Business** is a quiet grey button on Me, across the page under the grid, with the two-arrows icon (MESITA-6340); since MESITA-6348 it pushes `/business`, with no arrow out of the app. With no place yet it opens Add a place.
- **Switch to Mesita** ends the Business menu, under Account, as on the web (MESITA-6330): it closes `/business`, and the guest is where they left.
- The app remembers the last side and the last place on the device; reopened on Business, it pushes `/business` over Home at launch. Swipe-back is off on the Business root.
- The guest place screen's "Is this your business?" opens `/business/claim/<placeId>` in the app.

## The door: who may enter

- The server's rule does not change: a `business-*` door takes only an account with a Google identity (`isGoogleAccount` in `_shared/core/auth-super-admin.ts`, MESITA-3105); anything else gets 403 `google_only`.
- A guest signed in with Google enters. A guest signed in with Apple or a phone number sees one screen, `business/google`: "Continue with Google" **links** Google to the same account (`supabase.auth.linkIdentity`), so one user holds both roles and switching sides never switches accounts. If that Google account is already another Mesita user, the screen says so and offers to sign in with it instead.
- **Sign in as Business** is a plain line under Apple · Google · phone on sign-in: Google sign-in, landing on `/business`. Onboarding (name, sex, year) waits until that person opens the guest side.
- A `google_only` answer from any call opens `business/google`. The door's rule is pure and has a test (auth).
- Inside, `/business` follows the web's post-sign-in rule: exactly one place you own opens its Profile; otherwise Places. Which places a person sees is the server's (`business-identity-get`: the places they run; any place for Mesita staff).

## Routes

```txt
src/app/business/
  _layout.tsx                the door and the Business stack
  index.tsx                  one owned place → its Profile, else Places
  google.tsx                 link Google
  places.tsx · add.tsx · claim/[placeId].tsx · account.tsx
  place/[placeId]/
    _layout.tsx              top bar, side menu, the place read; "Not your place" on 404
    index.tsx                → profile
    customers · views · visits · vouchers · gifts · payouts     Monitor (the menu)
    card-payments                                              Monitor (links only, the web's /money)
    profile · premier · payments · general                     Manage
    onboard                                                    opens Payments (old links)
    all                                                        from General's All products
    admin                                                      Mesita staff only
```

- A menu row replaces the page; Back never walks menu history.
- A row's detail is the web's `?open=<id>`; filters are the web's `?id=` and `?customer=`; a web anchor (`#reviews`, `#credits-account`) is a `section` param that scrolls to and opens that box.
- The web's redirects hold: reservations and settings open General at that section, credits opens Payments at Credit, reviews opens Profile at Reviews; onboard opens Payments, the one row, as on the web (MESITA-6371).
- A link to `business.mesita.ai/places/<id>/<tab>` opens `/business/place/<id>/<tab>` (`/money` → `card-payments`), through `+native-intent.tsx` (section 6, rule 9).

## The frame

The web's phone layout (B2, MESITA-6327), drawn natively, never the system drawer:

- **Top bar**, 56pt, the app's one header height (`components/top-bar.tsx`): the menu button (a grey dot and a spoken line when a row has news), the page's name, the place photo (opens Places).
- **Side menu**, 288pt from the left over a 40% scrim: the wordmark; **Place** card (photo, name, role; "Add a place"); **Monitor**: Customers · Views · Visits · Vouchers · Gifts · Payouts; **Manage**: Profile · Premier · Payments · General · Admin (staff); pinned foot: **Account**, then **Switch to Mesita**. Rows, the lit pill, the news dots, the dark staff variant and the greyed rows before a place is chosen are the web's.
- **Page header** under the bar: the page's English label, its one line from `tabs.<tab>`, and its action (Export, Open Stripe, All products, Enriching).
- The open row's icon is a heavier lucide stroke where the web fills its Phosphor icon.
- Shared states: page-shaped bones while loading; "These didn't load." with Try again; the owner-only card on 403 `owner_only`; "Not your place" on 404, which forgets the remembered place. Every list pulls to refresh.

### Built (MESITA-6348)

- Every route above exists. A page not drawn yet shows its header, its line and "Open on business.mesita.ai" (`ComingScreen`) until its issue replaces it.
- The frame (`features/business/screens/frame-screen.tsx`) holds the door, the top bar and `components/side-menu.tsx`; the menu model is `access/menu.ts`, the web's `menu()` row for row. Which place it works on: the URL's, else the remembered one (while you run it; for staff until `business-place-get` answers 404), else the first you run.
- The door: the device reads the account's providers from the session; no Google → `business/google`, which links it (`access/google.ts`). A `google_only` answer moves the door too; auth no longer reads it as a dead session.
- Root: `business` is its own route group, `signedIn` (any signed-in account, onboarding owed or not). A `/business…` sign-in target is taken mid-onboarding and holds onboarding back (`isBusinessPath`). The last side is "business" while the frame is mounted; at launch a signed-in app on that side pushes `/business`. The last place is a `plain` preference.
- Words: `src/generated/business/i18n/index.ts`, generated beside the catalogs, loads them as the `business` namespace (`access/words.ts`), English unless `business_language` is on.
- Links: a `business.mesita.ai` address maps to its Business route (`features/auth/links.ts`); without associated domains, only through `mesita://`.
- "Is this your business?" and Upgrade's owner box open `/business/claim/<id>`; signed out, sign-in comes back to it.

### Pages built

Each mirrors the web parts named. Monitor's shared parts live in `monitor/`: `MonitorPage` (header, bones, owner-only, errors), `useMonitorList` (filters, Older, links) and a cited port of `lib/monitor.ts`. Export and live refresh: MESITA-6360.

- Places, Account (6356): `PlacesBoard`, `AccountCard`, `LanguageRow`.
- Add a place, Claim (6358): `ClaimSearch`, `AddPlaceDialog`, `ClaimDialog`, `ClaimForm`, as full-screen sheets.
- Customers (6359): `CustomersList` phone rows, `CustomersAnalyticsCard`.
- Visits, Card payments (6362): `VisitRows`, `VisitBreakdown`, the `payments` table.
- Vouchers, Gifts (6364): the tables, `voucherTicket`'s sheet, the off frame.
- Views (6366): `ViewsAnalytics`, `ViewsLog`; a sheet button opens Instagram.
- Payouts (6367): `PayoutsPage`, `Payouts`, `OpenStripeButton` (in-app browser).
- Profile (6368, 6370): `PlaceSection`, `PhotosCard`, `ProfilePictureCard`, `ReviewsSummary`, `PlaceSaveBar`; `profile/` holds the draft (kept across menu pages), the patch rule and its test. Preview opens the guest place screen.
- Premier (6372): `PremierPanel` minus Buy, Upgrade, Renew and Referral code; the web's "not available" line instead.
- All products (6376): `ProductCatalog` as one bordered card of rows per section, "Available now" (Profile, Premier, Payments, Reservations; each opens its page, Reservations opens General as on the web) apart from "Coming" (ten rows, no tap, a grey `StatusBox`). Words are `all.*`, product names English; it reads nothing from the server. The web's Phosphor glyphs with no lucide twin here stand in: Marketing Agent `sparkles`, Orders `receipt-text`, Terminal `card`, POS `layout-grid`. General's **All products** pill lands with General (MESITA-6377).

### The kit (MESITA-6350)

`src/components/`: `data-table`, `stat-grid`, `detail-sheet`, `split-bar`, `switch`, `text-area`, `read-field` (with `OpenLink`, `CopyButton`), `save-bar`, `filter-banner`, `older-button`, `badges` (with `GuestAvatar`), `two-tap-button`, `section-card`, `steps`, each its web twin. `/kit` draws them for `pnpm shot` in dev builds. Home's "Upgrade your place" opens `/business/add` in the app.

## Code

```txt
src/features/business/
  access/     the door, the identity read, last side and place, the menu model, the place channel
  places/  monitor/  profile/  premier/  payments/  general/  admin/   one per menu group
```

- Each has a feature's shape (section 5). `business` is last in `FEATURES` (`lint/layers.mjs`, MESITA-6338), so no guest feature may import it. A whole `business-*` Edge Function name in a string is refused outside `features/business`, and a `consumer-*` one inside it; `lint/fixture/` holds the wrong cases.
- `lib/edge.ts` has `callBusiness` (MESITA-6338), `callEdge`'s path (timeouts, contract header, the one 401 refresh, `EdgeError`) for `business-*` names without the anonymous gate; `callBusinessForm` sends a photo as multipart. A `google_only` refusal is heard through `onRefusal`; `owner_only` is a page's own state. `_shared/guards/ef-caller-acl.test.ts` lets `mobile-consumer` call `business-*` beside `web-business`.
- Realtime gains one topic, the web's `place:<id>` (event `change`), open only while a place page is open and the `realtime` flag is on. Monitor refetches on it like the web's `LiveRefresh` (600 ms, new rows marked 4 s), except Views and Payouts, as on the web.
- **Words and rules are generated, never retyped.** `deno task sync-shared` copies the 21 Business catalogs (`apps/web-business/src/i18n/locales/<namespace>/{en,es-MX,pt-BR}.json`) into `src/generated/business/i18n/` (MESITA-6338); the `shared` workflow fails a PR whose copy drifted. The web's rule files import its `@/…` paths, so Monitor keeps a cited port in `monitor/` (formats, links, the voucher ticket); money and statuses stay generated. Menu, button and column labels stay English literals, as on the web; the side follows the app's language behind `business_language`.
- Admin's Deep Update and enrichment read are `admin-*` doors (MESITA-5981); Admin is built last, and that page decides whether the law names them or they get `business-*` twins.

## Where the phone's control differs

| Web | Phone |
| --- | --- |
| `<dialog>` modal | a bottom sheet or `Window`; a yes/no is a system alert with the same words |
| Row modal | a detail sheet: face, title, badge, big figure, lines, actions, id |
| Data table | a horizontally scrolling table with a sticky guest column; Customers, Visits and Payouts keep the web's phone rows |
| Drag to reorder photos | the ← → buttons the web also has; Make cover always visible |
| File input and canvas resize | the photo picker and image manipulator, same 2048 px, JPEG 0.85, 3.8 MB and count limits |
| `<input type=time>`, `<select>` | the system time picker; a picker sheet |
| Google Maps iframe | a still map of the pin; a tap opens Maps |
| Stripe by `window.location`, `?stripe=` and `?refill=` returns | the in-app browser (`openCheckout`, `openWebFlow`) with the same return params |
| `beforeunload` and the history trap on Profile | the discard alert on Back, Switch to Mesita, switching place and Sign out; changing menu page keeps the draft |
| CSV download | the same file, handed to the share sheet |
| `router.refresh`, the new-build watcher | refetching the page; the app's own update flow, which never interrupts a task |

## Decisions

- `decision:` the folder stays `apps/mobile-consumer`; its package law names both sides.
- `decision:` the mirror includes Card payments, All products and Admin.
- `decision:` the door links Google rather than relaxing `google_only` (Pato: "Yes, turn it on", 2026-12-07).
- `decision:` Premier on the phone shows everything but Buy, Upgrade and Renew; in their place the web's own non-buyer line (Pato: "your call", 2026-12-07). Section 12: the phone may neither sell Premier nor point to where it is sold (Apple 3.1.3(g) and 3.1.1(a); Play the same). Apple's in-app purchase for Premier is a later issue.
- **Checked (MESITA-6338):** Stripe's `return_url` takes any `https://*.mesita.ai` address (`isAllowedReturnUrl`), so the app's return page needs no backend change. Manual identity linking is **on** (Pato 2026-12-07, MESITA-6343): `enable_manual_linking = true` in `config.toml` and the cloud's Authentication › Allow manual linking. Linking a phone or Apple identity to a staff Google account ends its admin access, since `admin-*` doors take only a Google-only account (`isGoogleOnlyAccount`).

## Order of work

One issue and PR per page ("Pages built"), then a parity walk and an issue on business.mesita.ai. Tests are owed only for the door (auth), Profile's patch (unwanted writes) and the offers switch and cash Received (money).

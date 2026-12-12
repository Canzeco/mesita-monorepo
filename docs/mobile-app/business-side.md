# Two sides: Mesita and Mesita Business

`apps/mobile` is one app with two sides: **Mesita**, the guest's, and **Mesita Business**, a place's. A person switches inside the app; nothing reinstalls and no browser opens. The Business side is a functional twin of the web console `apps/web-business` (business.mesita.ai): the same pages, boxes in the same order, fields, limits, words, states, Edge Functions, and role and flag rules, drawn in this app's look. Only a control changes, where the web's cannot exist on a phone. What Mesita Business is for, and its pages' meaning, is [Business app](../business-app/README.md); this page is how the phone carries it.

## The mirror rule

Build a Business page from the web's code on the day: when this doc and `apps/web-business` differ, the web's behaviour is the target. The look is this app's design system (Inter, grey, monochrome), not the web's Fraunces titles or radii ([Design system](design-system.md)). A relevant change under `features/business` lands on `apps/web-business` too, in the same PR or a linked one (package law in `apps/mobile/CLAUDE.md`).

## Switching sides

- Business is one root screen above the guest tabs, `/business`; the bottom bar is covered and swipe-back is off on its root.
- **Switch to Business** is the ink "Mesita Business" card on Me, under the tiles and the pink Referrals card; it pushes `/business`. With no place yet, Business opens Add a place.
- **Switch to Mesita** is the pink **Mesita app** tile at the foot of the Business menu, beside Account: it closes `/business`, and the guest is where they left.
- The app remembers the last side and the last place on the device (`features/business/access/side.ts`). Reopened on Business, a signed-in app pushes `/business` over Home at launch.
- The guest place screen's "Claim this business" and Upgrade's owner box open `/business/claim/<placeId>` in the app, after sign-in if needed.

## The door: who may enter

- **The server's rule.** A `business-*` function takes only an account with a Google identity under its own email and no password identity (`isBusinessGoogleAccount` in `_shared/core/auth-super-admin.ts`); anything else gets 403 `google_only` ([Business app › sign-in](../business-app/README.md)).
- **Google guests enter.** The device reads the account's providers from the session. A guest signed in with Apple or a phone number sees one screen, `business/google`: "Continue with Google" **links** Google to the same account (`supabase.auth.linkIdentity`, `access/google.ts`), so one person holds both roles and switching sides never switches accounts. If that Google account is already another Mesita user, the screen says so and offers to sign in with it instead. Manual linking is on (`enable_manual_linking = true` in `supabase/supabase/config.toml`, and in the cloud's Auth settings).
- **Sign in as Business** is a plain line under the ways in on sign-in: Google sign-in, landing on `/business`. Onboarding (name, sex, year) waits until that person opens the guest side.
- A `google_only` answer from any call opens `business/google`; auth does not read it as a dead session. The door's rule is pure and tested (`access/door.test.ts`). Linking cannot help an account that has Google plus a password identity, or Google under another email: that screen loops for it.
- **Inside.** `/business` follows the web's rule: exactly one place you own opens its Inbox; otherwise Places. Every "open this place" (Places, Account, Add a place, a place link with no page) lands on Inbox. Which places a person sees is the server's (`business-identity-get`: the places they run; any place for Mesita staff).
- Linking a phone or Apple identity to a staff Google account ends its admin access, since `admin-*` functions take only a Google-only account (`isGoogleOnlyAccount`).

## Routes

```txt
src/app/business/
  _layout.tsx                the door and the Business stack
  index.tsx                  one owned place → its Inbox, else Places
  google.tsx                 link Google
  places.tsx · add.tsx · claim/[placeId].tsx · account.tsx
  place/[placeId]/
    _layout.tsx              top bar, side menu, the place read; "Not your place" on 404
    index.tsx                → inbox
    inbox                                                    where a place opens
    customers · views · visits · vouchers · gifts · payouts   Analytics
    card-payments                                            Analytics, by link only (the web's /money)
    profile · premier · payments · general                   Manage
    bids                                                     behind the bids flag
    all                                                      from General's All products
    admin                                                    Mesita staff only
    onboard                                                  old links: opens Payments
```

- `business` is its own route group: any signed-in account, onboarding owed or not ([Routing: who may open what](route-access.md)).
- A menu row replaces the page; Back never walks menu history.
- A row's detail is the web's `?open=<id>`; filters are the web's `?id=` and `?customer=`; a web anchor (`#reviews`, `#credits-account`) is a `section` param that scrolls to and opens that box.
- The web's redirects hold: reservations and settings open General at that section, credits opens Payments at Credit, reviews opens Profile at Reviews, onboard opens Payments.
- `business.mesita.ai/places/<id>/<tab>` maps to `/business/place/<id>/<tab>` in `features/auth/links.ts`; today such a link arrives only through `mesita://`, since `business.mesita.ai` is not an app-link host.

## The frame

The web's phone layout, drawn natively, never the system drawer. Since MESITA-6781 the web console has a newer design the phone does not wear yet: a wine header band, no Inbox (Bids opens first, past bids under Performance) and Analytics renamed Performance. `features/business/screens/frame-screen.tsx` holds the door, the top bar and `components/side-menu.tsx`; the menu model is `access/menu.ts`, the web's `menu()` row for row.

- **Which place:** the URL's, else the remembered one (while you run it; for staff until `business-place-get` answers 404), else the first you run.
- **Top bar,** 56pt (`components/top-bar.tsx`): the menu button (a grey dot and a spoken line when a row has news), the page's name ("Analytics" on every Analytics page), the place photo (opens Places).
- **Analytics strip** (`components/analytics-strip.tsx`, the web's AnalyticsTabs): under the top bar on every Analytics page, one row of pills, Customers · Views · Visits · Vouchers · Bids (with its flag) · Gifts · Payouts, the open page in ink; Card payments has no pill.
- **Period picker** (MESITA-6754, the web's): under the Analytics strip, This week · This month · Last 90 days · All time (`components/period-picker.tsx`). One pick for every Analytics page, remembered on the device, This month until the first pick; every Analytics read and its query key carries it, and Export reads it too ([Analytics](../business-app/monitor.md)).
- **Money pages lock until payments are on** (MESITA-6729, the web's rule in [Overview](../business-app/overview.md)): while Stripe does not charge or the Credit Account is unsigned (`paymentsOn` in `access/menu.ts`), Visits, Vouchers, Bids, Gifts, Card payments and Payouts wear a lock on their pill and the frame draws one **Set up payments** panel (`components/set-up-payments.tsx`) in place of the page, with a button to Payments. Customers, Views, Inbox, Profile, Premier and General open on day one. Payments wears a blue **Complete** box while the payments onboarding is unfinished.
- **Inbox** (`screens/inbox-screen.tsx`, the web's inbox page): only what needs the owner now, most urgent first. Live bids first and biggest, each with what the place receives, the credit it owes, the time left and one wine **Accept or pass** that opens the bid on Bids; then, while the place is not onboarded, the payments step now ("Set up payments · Step N of 3") with one button to Payments; then the last three payouts with See all. Nothing pending reads "Nothing needs you right now." Payments no longer shows the fee breakdown.
- **Side menu,** 288pt from the left over a 40% scrim, near-black for everyone: the wordmark; the place as a card (photo, name, role) with one **Switch place** pill (the Add screen, which now lists your places under its search); then one flat list, the web's (MESITA-6731, phone MESITA-6735): **Inbox** (a green "N live" while bids are live) · **Analytics** · Profile · Premier · Payments · General · Admin (staff only), with no group labels; a pinned **Account** row under a hairline; Account holds your places and **Switch to Mesita Guest** (MESITA-6720).
- **Page header** under the bar: the page's English label and its one line, then its actions (Export, Open Stripe, All products, Enriching) in a wrapping row, each 44pt (`features/business/components/page-head.tsx`).
- **Shared states:** page-shaped bones; "These didn't load." with Try again; the owner-only card on 403; "Not your place" on 404, which forgets the remembered place. Lists pull to refresh.

Each page and the web parts it mirrors: [The Business side, page by page](business-pages.md).

## Code

```txt
src/features/business/
  access/      the door, the identity read, last side and place, the menu model, the words
  places/  monitor/  profile/  premier/  payments/  general/  bids/  admin/
  components/  screens/
```

- `business` is last in `FEATURES`, so no guest feature may import it; lint refuses a `business-*` name outside it and a `consumer-*` name inside it ([How the code is organised](code-organisation.md)).
- `lib/edge.ts` has `callBusiness` (the same path as `callEdge` without the anonymous gate), `callBusinessForm` for a photo upload, and `callAdmin`, which takes exactly two admin functions: `admin-place-enrichment-get` (Enriching) and `admin-place-reviews-reload` (Deep Update). `ef-caller-acl.test.ts` lists them as reviewed exceptions for `mobile`; they open only for a Google-only staff account. `google_only` is heard through `onRefusal`; `owner_only` is a page's own state.
- **Realtime:** one Business topic, `place:<id>` (event `change`), open only while a live Monitor list is on screen, the app is in front and the `realtime` flag is on (`useLivePlace` in `lib/realtime/`).
- **Words and rules are generated, never retyped.** `deno task sync-shared` copies the place-states rules with the guest's shared rules, and the web console's catalogs into `src/generated/business/i18n/`. `access/words.ts` reads them in the app's language while `business_language` is on, else English ([Languages](../languages/README.md)). The web's rule files import its `@/…` paths, so Monitor keeps a cited port in `monitor/`; money and statuses stay generated. Menu, button and column labels stay English, as on the web.
- Stripe's `return_url` takes any `https://*.mesita.ai` address (`isAllowedReturnUrl`), so the app needs no return rule of its own.
- Tests cover the door (auth), Profile's patch (unwanted writes) and Payments' money rules.

## Where the phone's control differs

| Web | Phone |
| --- | --- |
| `<dialog>` modal | A bottom sheet or `Window`; a yes/no is a system alert with the same words |
| Row modal | A detail sheet: face, title, badge, big figure, lines, actions, id |
| Data table | The web's own phone layout: one card of rows (`monitor/phone-rows.tsx`); nothing scrolls sideways |
| Drag to reorder photos | The ← → buttons the web also has; Make cover always visible |
| File input and canvas resize | The photo picker and image manipulator, with the same 2048px, JPEG 0.85, 3.8 MB and count limits |
| `<input type=time>`, `<select>` | The system time picker; a picker sheet |
| Google Maps iframe | A still map of the pin; a tap opens Maps |
| Stripe by `window.location` and its returns | The in-app browser (`openCheckout`, `openWebFlow`) with the same return params |
| `beforeunload` on Profile | The discard question on Back, Switch to Mesita, another place and Sign out (`profile/leave.ts`) |
| CSV download | The same file, handed to the share sheet |
| `router.refresh`, the new-build watcher | Refetching the page; the app's own update flow |

## What the Business side does not sell

Premier on the phone shows everything but Buy, Upgrade and Renew; in their place is the web's own non-buyer line ([What the stores let the phone app sell](store-rules.md)). On the subscription card, Turn off renewal is drawn; turning renewal back on, Upgrade to Max, and card and invoices are not.

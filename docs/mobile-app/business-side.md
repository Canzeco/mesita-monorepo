# The Business side: Mesita Business

**Mesita Business** is a place's phone app, its own store app beside Mesita, built from `apps/mobile` with its own route tree, `business/src/app` ([Two apps](two-apps.md)). It is a functional twin of the web console `apps/web-business` (business.mesita.ai): the same pages, boxes in the same order, fields, limits, words, states, Edge Functions, and role and flag rules, in the web's colours and cards at its phone width (MESITA-6782). Only a control changes, where the web's cannot exist on a phone. It is [catching up](business-app-later.md) with the web. What Mesita Business is for, and its pages' meaning, is [Business app](../business-app/README.md); this page is how the phone carries it.

## The mirror rule

Build a Business page from the web's code on the day: when this doc and `apps/web-business` differ, the web's behaviour is the target. The look is the web's too: a wine `#940543` header band, an ink menu, a paper ground, cards of settings rows, and wine for the page's main action. Two things stay the app's own: Inter, never the web's Fraunces titles, and the app's radii ([Design system](design-system.md)). `businessColors` in `shared/src/theme.ts` carries the colours, and every Business screen draws with it; shared components read the side's palette from `components/palette.tsx`, so guest screens keep their ink buttons.

## Getting there

- **In Mesita Business,** signed out is Sign in with Google; signed in, the app opens `/business`.
- **From Mesita,** the Business tile on Me, Claim this business on a place and Upgrade's owner box, a Premier notice and a team's bid push open the same page on business.mesita.ai ([Two apps](two-apps.md)).
- **Back to Mesita** is Open Mesita on Account. The app remembers the last place on the device (`features/business/access/side.ts`).

## The door: who may enter

- **The server's rule.** A `business-*` function takes an account with a confirmed email and a Google or email-code identity under it (`isBusinessAccount` in `_shared/core/auth-super-admin.ts`; the email code is web only for now, MESITA-7565); anything else gets 403 `google_only` ([Business app › sign-in](../business-app/README.md)).
- **Google signs in.** Mesita Business's only way in is Google (`signInAsBusiness`), landing on `/business`; guest onboarding (name, sex, year) is never asked here.
- **Google is linked.** The device reads the account's providers from the session. An account without Google sees one screen, `business/google`: "Continue with Google" **links** Google to the same account (`supabase.auth.linkIdentity`, `access/google.ts`), so one person holds both roles under one account. If that Google account is already another Mesita user, the screen says so and offers to sign in with it instead; Sign out is under it. Manual linking is on (`enable_manual_linking = true` in `supabase/supabase/config.toml`, and in the cloud's Auth settings).
- A `google_only` answer from any call opens `business/google`; auth does not read it as a dead session. The door's rule is pure and tested (`access/door.test.ts`). Linking cannot help an account that has Google plus a password identity, or Google under another email: that screen loops for it.
- **Inside.** `/business` follows the web's rule: exactly one place you own opens it; otherwise Places. Every "open this place" (Places, Account, Add a place, a place link with no page) lands on Bids, or on Activity › Customers while the `bids` flag is off. Which places a person sees is the server's (`business-identity-get`: the places they run; any place for Mesita staff).
- Linking a phone or Apple identity to a staff Google account ends its admin access, since `admin-*` functions take only a Google-only account (`isGoogleOnlyAccount`).

## Routes

```txt
business/src/app/
  _layout.tsx                the app: Sign in, or the frame; update and suspended gates
  index.tsx · sign-in.tsx · delete-account.tsx · kit.tsx
business/
  _layout.tsx                the door and the Business stack
  index.tsx                  one owned place → that place, else Places
  google.tsx                 link Google
  places.tsx · add.tsx · claim/[placeId].tsx · join/[id].tsx · account.tsx
  place/[placeId]/
    _layout.tsx              top bar, side menu, the place read; "Not your place" on 404
    index.tsx                → bids, or customers without the flag
    bids                                                     live bids, behind the bids flag
    customers · views · likes · bookings · visits ·
    vouchers · past-bids · gifts · payouts                   Activity's sub-pages (one menu row)
    card-payments                                            Activity, by link only (the web's /activity/money)
    profile · premier · team
    payments/ index · [view]                                 Commerce, and its sub-pages setup · manage · terminate
    admin/ index · [view]                                    Mesita staff only; its sub-pages scores · rush · status · lifecycle · actions · sources · team · data
    general                                                  old links: opens Team
    onboard                                                  old links: opens Commerce
```

- `business` opens for any signed-in account, onboarding owed or not; signed out, the app is Sign in.
- A menu row replaces the page; Back never walks menu history.
- A row's detail is the web's `?open=<id>`; filters are the web's `?id=` and `?customer=`; a web anchor (`#credits-account`) is a `section` param that scrolls to that box.
- The web's redirects hold: credits and onboard open Commerce; reviews and all open Profile. General, reservations and settings open Team, which shows the old General page until Team's and Profile's catch-ups land.
- **Stand-ins (MESITA-7581).** Every web route exists here. Until its screen catches up, Commerce's and Admin's sub-pages open the whole page, and Join shows its header and **Open on the web** (`WebStub`, `components/page-head.tsx`).
- `business.mesita.ai/places/<id>/<tab>` (Activity's `/activity/<tab>`, Commerce's and Admin's `/<view>`, and `/join/<id>` too) maps to `/business/place/<id>/<tab>` in `features/auth/links.ts` (`readBusinessLink`), and back in `businessWebUrl`; today such a link arrives only through `mesita-business://`, since `business.mesita.ai` is not an app-link host.

## The frame

The web's phone layout, drawn natively, never the system drawer. `features/business/screens/frame-screen.tsx` holds the door, the top bar and `components/side-menu.tsx`; the menu model is `access/menu.ts`, the web's `menu()` row for row.

- **Which place:** the URL's, else the remembered one (while you run it; for staff until `business-place-get` answers 404), else the first you run.
- **Top bar,** 56pt (`components/top-bar.tsx`): the menu button (a grey dot and a spoken line when a row has news), the page's name, the place photo (opens Places).
- **Activity's row** (`components/performance-strip.tsx`, the web's ActivityTabs; MESITA-7147): under the header of every Activity sub-page, which says Activity over the sub-page's one line, an ink select names the open sub-page and moves to the others (Customers · Engagement · Reservations · Visits · Vouchers · Bids with its flag · Gifts · Payouts, every one from day one; until payments are turned on the money ones read **· Locked**, as the web's pills wear a padlock; Card payments only while it is open; MESITA-7586), as Profile's section select does. Beside it the **period picker** (MESITA-6754, the web's): a select pill, Last 7 days · Last 30 days · Last 90 days · All time (MESITA-6863), drawn in the same strip, its choice kept by `monitor/period.ts`. One pick for every Activity page, remembered on the device, Last 30 days until the first pick; every read and its query key carries it, and Export reads it too ([Activity](../business-app/monitor.md)).
- **Engagement** (`screens/views-screen.tsx`, the web's activity/views, MESITA-7474, MESITA-7586): Views · Clicks · Likes on top, each with its one-line meaning; three pills of the same names under them, each with its own numbers (Views: Home, Search, Memo, Social; Clicks: guests, came back, anonymous; Likes: how many clicks became one; no chart yet). Clicks and Likes end with their table and Export; Views has none. The old Likes address opens Engagement on Likes.
- **Reservations** (`screens/bookings-screen.tsx`, the web's activity/bookings, MESITA-7413): the tables guests booked through Mesita (`business-place-reservations-list`), the line that says bookings from another system are not here, a row per table with its catalog status, a sheet with the note, and Export.
- **Bids and Activity's money lists wait for payments** (MESITA-7102, MESITA-7223, the web's rule in [Overview](../business-app/overview.md#the-console-grows-with-the-place)): while the place has never held a live balance limit (`onboarded` from business-place-get), the live Bids row wears a padlock and Activity's select names the money lists **Visits · Locked** and so on (MESITA-7586). A money list opened by link, and Bids, show one **Set up Commerce** panel under the page's header, with no selects and a **Start selling** button to Commerce (`components/set-up-payments.tsx`). Activity, Profile, Premier and Team open on day one, and Commerce wears the web's pink **Activate** pill with white words (MESITA-7572). One-way: Stripe or the credits going off later locks nothing.
- **Side menu,** 288pt from the left over a 40% scrim, the design system's ink for everyone: the wordmark, no Beta tag; the place as one card that is the switch (photo, name, your role unless you own it, a chevron; MESITA-6852), which opens Places; with no place it reads **Choose a place**, or **Add your first place** (opens Add) for someone who runs none; then the web's rows: live **Bids** while the flag is on (a wine count while bids are live), one **Activity** row lit on every Activity sub-page (Pato, 2026-12-16, MESITA-7147), then Profile · Premier · Commerce · Team · Admin (staff only), one list with no titles (MESITA-7177); a pinned **Account** row under a hairline, wearing the Google photo or the initials and your Google name (else the email; MESITA-7466); Account holds your places, **Open Mesita** and **Delete account** (MESITA-6720, MESITA-6832).
- **Page header** under the bar: a wine band with the page's English label and its one line, then its actions (Export, Open Stripe, Preview) in a wrapping row, each 44pt and white on wine (`features/business/components/page-head.tsx`).
- **Shared states:** page-shaped bones; "These didn't load." with Try again; the owner-only card on 403; "Not your place" on 404, which forgets the remembered place. Lists pull to refresh.

Each page and the web parts it mirrors: [The Business side, page by page](business-pages.md).

## Code

```txt
business/src/features/business/
  access/      the door, the identity read, the last place, the menu model, the words
  places/  monitor/  profile/  premier/  payments/  general/  bids/  admin/
  components/  screens/
```

- `business` is last in `FEATURES`, so no guest feature may import it, and only `business/src/app` routes import it; lint refuses a `business-*` name outside it and a `consumer-*` name inside it ([How the code is organised](code-organisation.md)).
- `lib/edge.ts` has `callBusiness` (the same path as `callEdge` without the anonymous gate), `callBusinessForm` for a photo upload, and `callAdmin`, which takes exactly one admin function, `admin-place-reviews-reload` (Deep Update). `ef-caller-acl.test.ts` lists it as a reviewed exception for `mobile`; it opens only for a Google-only staff account. `google_only` is heard through `onRefusal`; `owner_only` is a page's own state.
- **Realtime:** one Business topic, `place:<id>` (event `change`), open only while a live Monitor list is on screen, the app is in front and the `realtime` flag is on (`useLivePlace` in `lib/realtime/`).
- **Words and rules are generated, never retyped.** `deno task sync-shared` copies the place-states rules with the guest's shared rules, and the web console's catalogs into `business/src/generated/business/i18n/`. `access/words.ts` reads them in the app's language while `business_language` is on, else English ([Languages](../languages/README.md)). The web's rule files import its `@/…` paths, so Monitor keeps a cited port in `monitor/`; money and statuses stay generated. Menu, button and column labels stay English, as on the web.
- Stripe's `return_url` takes any `https://*.mesita.ai` address (`isAllowedReturnUrl`), so the app needs no return rule of its own.
- Tests cover the door (auth), Profile's patch (unwanted writes) and Commerce's money rules.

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
| Stripe by `window.location` and its returns | The in-app browser (`openCheckout`) with the same return params |
| `beforeunload` on Profile | The discard question on Back, Open Mesita, another place and Sign out (`profile/leave.ts`) |
| CSV download | The same file, handed to the share sheet |
| `router.refresh`, the new-build watcher | Refetching the page; the app's own update flow |

## What the Business side does not sell

Premier on the phone shows everything but the purchase buttons; in their place is the web's own non-buyer line ([What the stores let the phone app sell](store-rules.md)). On the subscription card, Turn off renewal is drawn; turning renewal back on, Upgrade to Max, and card and invoices are not.

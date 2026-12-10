# 13. Two sides: Mesita and Mesita Business (MESITA-6334, 2026-12-07)

Pato, 2026-12-07: the Business app moves into the phone app. `apps/mobile` becomes one app with two sides, **Mesita** (the guest's) and **Mesita Business** (a place's). A person switches inside the app; nothing reinstalls and no browser opens. business.mesita.ai (B2) keeps working until the phone reaches parity; retiring it is a later issue.

## The mirror rule

The Business side is a **functional twin** of `apps/web-business`: the same pages, boxes in the same order, fields and limits, words, states, Edge Functions, and role and flag rules. Only a control changes, where the web's cannot exist on a phone (table below). The look is this app's design system (section 9: Inter, grey, monochrome), not the web's Fraunces titles or radii. Build a page from the web's code on the day; this page and B2 lag it.

## The two sides

- The guest side stays as it is. Business is one root screen above the guest tabs, `/business`; the bottom bar is covered.
- **Switch to Business** is an ink card on Me under the grid titled "Mesita Business", with a store icon and an arrow-left-right mark, after the pink Referrals card (MESITA-6520; `me-screen.tsx`); it pushes `/business`. With no place yet it opens Add a place.
- **Switch to Mesita** is the pink **Mesita app** tile at the foot of the Business menu, beside Account (MESITA-6536; MESITA-6330): it closes `/business`, and the guest is where they left.
- The app remembers the last side and the last place on the device; reopened on Business, it pushes `/business` over Home at launch. Swipe-back is off on the Business root.
- The guest place screen's "Is this your business?" opens `/business/claim/<placeId>` in the app.

## The door: who may enter

- The server's rule does not change: a `business-*` door takes only an account with a Google identity under its own email and no password identity (`isBusinessGoogleAccount` in `_shared/core/auth-super-admin.ts`, MESITA-3105, MESITA-6592); anything else gets 403 `google_only`.
- A guest signed in with Google enters. A guest signed in with Apple or a phone number sees one screen, `business/google`: "Continue with Google" **links** Google to the same account (`supabase.auth.linkIdentity`), so one user holds both roles and switching sides never switches accounts. If that Google account is already another Mesita user, the screen says so and offers to sign in with it instead.
- **Sign in as Business** is a plain line under Apple · Google · phone on sign-in: Google sign-in, landing on `/business`. Onboarding (name, sex, year) waits until that person opens the guest side.
- A `google_only` answer from any call opens `business/google`. The door's rule is pure and has a test (auth). Linking cannot help an account that already has Google but also a password identity, or Google under another email (MESITA-6592): that screen loops for it. Production had none at landing.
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
- **Side menu**, 288pt from the left over a 40% scrim: near-black for everyone (MESITA-6536, Pato's pick of design B, dark): the wordmark; the place as a card one step lighter (photo, name, role) with **Change** (to `/places`) and **Add a place** pills inside it; **Monitor**: Customers · Views · Visits · Vouchers · Gifts · Payouts; **Manage**: Profile · Premier · Payments · General · Admin (staff); pinned foot: two tiles, **Account** (outlined) and the pink **Mesita app**; group labels in small caps. Rows, the lit pill, the news dots and the greyed rows before a place is chosen are the web's.
- **Page header** under the bar: the page's English label and its one line from `tabs.<tab>` stand alone; its actions (Export, Open Stripe, All products, Enriching) wrap in a row under them, each 44pt, as the web below lg (MESITA-6550, phone MESITA-6551; `components/page-head.tsx`).
- The open row's icon is a heavier lucide stroke where the web fills its Phosphor icon.
- Shared states: page-shaped bones; "These didn't load." with Try again; the owner-only card on 403; "Not your place" on 404, forgetting the remembered place. Lists pull to refresh.

### Built (MESITA-6348)

- Every route above is drawn.
- The frame (`features/business/screens/frame-screen.tsx`) holds the door, the top bar and `components/side-menu.tsx`; the menu model is `access/menu.ts`, the web's `menu()` row for row. Which place it works on: the URL's, else the remembered one (while you run it; for staff until `business-place-get` answers 404), else the first you run.
- The door: the device reads the account's providers from the session; no Google → `business/google`, which links it (`access/google.ts`). A `google_only` answer moves the door too; auth no longer reads it as a dead session.
- Root: `business` is its own route group, `signedIn` (any signed-in account, onboarding owed or not). A `/business…` sign-in target is taken mid-onboarding and holds onboarding back (`isBusinessPath`). The last side is "business" while the frame is mounted; at launch a signed-in app on that side pushes `/business`. The last place is a `plain` preference.
- Words: `src/generated/business/i18n/index.ts`, generated beside the catalogs, loads them as the `business` namespace (`access/words.ts`), English unless `business_language` is on.
- Links: a `business.mesita.ai` address maps to its route (`features/auth/links.ts`); for now only through `mesita://`.
- "Is this your business?" and Upgrade's owner box open `/business/claim/<id>`, after sign-in if needed.

### Pages built

Each page, the web parts it mirrors, and the kit: [13.1 The Business side, page by page](mobile-app-business-pages.md).

## Code

```txt
src/features/business/
  access/     the door, the identity read, last side and place, the menu model, the place channel
  places/  monitor/  profile/  premier/  payments/  general/  admin/   one per menu group
```

- `business` is last in `FEATURES` (`lint/layers.mjs`, MESITA-6338), so no guest feature may import it. A whole `business-*` Edge Function name in a string is refused outside `features/business`, and a `consumer-*` one inside it; `lint/fixture/` holds the wrong cases.
- `lib/edge.ts` has `callBusiness` (MESITA-6338), `callEdge`'s path (timeouts, contract header, the one 401 refresh, `EdgeError`) for `business-*` names without the anonymous gate; `callBusinessForm` sends a photo as multipart; `callAdmin` takes exactly the two admin doors below. A `google_only` refusal is heard through `onRefusal`; `owner_only` is a page's own state.
- Realtime gains one topic, the web's `place:<id>` (event `change`), open only while a live Monitor list is on screen, the app is in front and the `realtime` flag is on (`useLivePlace`, MESITA-6360). Monitor refetches on it like the web's `LiveRefresh` (600 ms, new rows marked 4 s), except Views and Payouts, as on the web.
- **Words and rules are generated, never retyped.** `deno task sync-shared` copies Place States' rules (`lib/place-states.ts`) with the guest's shared rules, and the 21 Business catalogs (`apps/web-business/src/i18n/locales/<namespace>/{en,es-MX,pt-BR}.json`) into `src/generated/business/i18n/` (MESITA-6338); the `shared` workflow fails a PR whose copy drifted. The web's rule files import its `@/…` paths, so Monitor keeps a cited port in `monitor/` (formats, links, the voucher ticket); money and statuses stay generated. Menu, button and column labels stay English literals, as on the web; the side follows the app's language behind `business_language`.
- Admin calls two `admin-*` doors, the web card's own (MESITA-5981): `admin-place-enrichment-get` (Enriching) and `admin-place-reviews-reload` (Deep Update, source `sync`). `apps/mobile/CLAUDE.md` names them; `ef-caller-acl.test.ts` lists them as reviewed exceptions for `mobile`. They open only for a Google-only staff account (see Decisions).

## Where the phone's control differs

| Web | Phone |
| --- | --- |
| `<dialog>` modal | a bottom sheet or `Window`; a yes/no is a system alert with the same words |
| Row modal | a detail sheet: face, title, badge, big figure, lines, actions, id |
| Data table | the web's own phone layout below lg (MESITA-6551): one card of rows, `monitor/phone-rows.tsx`, on every Monitor page; nothing scrolls sideways |
| Drag to reorder photos | the ← → buttons the web also has; Make cover always visible |
| File input and canvas resize | the photo picker and image manipulator, same 2048 px, JPEG 0.85, 3.8 MB and count limits |
| `<input type=time>`, `<select>` | the system time picker; a picker sheet |
| Google Maps iframe | a still map of the pin; a tap opens Maps |
| Stripe by `window.location`, `?stripe=` and `?refill=` returns | the in-app browser (`openCheckout`, `openWebFlow`) with the same return params |
| `beforeunload` and the history trap on Profile | the discard question on Back, Switch to Mesita, another place and Sign out (`profile/leave.ts`) |
| CSV download | the same file, handed to the share sheet |
| `router.refresh`, the new-build watcher | refetching the page; the app's own update flow, which never interrupts a task |

## Decisions

- `decision:` the folder stays `apps/mobile`; its package law names both sides.
- `decision:` the mirror includes Card payments, All products and Admin.
- `decision:` the phone's law names Admin's two `admin-*` doors rather than giving them `business-*` twins (6393, Restructure 2026-12-08); Pato can overrule.
- `decision:` the door links Google rather than relaxing `google_only` (Pato: "Yes, turn it on", 2026-12-07).
- `decision:` Premier on the phone shows everything but Buy, Upgrade and Renew; in their place the web's own non-buyer line (Pato: "your call", 2026-12-07). Section 12: the phone may neither sell Premier nor point to where it is sold (Apple 3.1.3(g) and 3.1.1(a); Play the same). Apple's in-app purchase for Premier is a later issue. The subscription card (MESITA-6473) follows: Turn off renewal (a cancellation) is drawn; renewal back on, Upgrade to Max and Manage card and invoices are not.
- **Checked (MESITA-6338):** Stripe's `return_url` takes any `https://*.mesita.ai` address (`isAllowedReturnUrl`), so the app's return page needs no backend change. Manual identity linking is **on** (Pato 2026-12-07, MESITA-6343): `enable_manual_linking = true` in `config.toml` and the cloud's Authentication › Allow manual linking. Linking a phone or Apple identity to a staff Google account ends its admin access, since `admin-*` doors take only a Google-only account (`isGoogleOnlyAccount`).

## Order of work

Every page is drawn, Admin included; next, a parity walk (6403) and an issue on business.mesita.ai. Tests are owed only for the door (auth), Profile's patch (unwanted writes), the offers switch and cash Received (money).

# 6. Routing

The file tree under `src/app` is the route table. Typed routes make every `href` a compile error if the file does not exist. There are no path constants; the one table of old addresses is `features/auth/links.ts` (rule 9).

## Rules

1. **A tab's stack holds what stays under the tab bar.** The tab's own screen and the pages a guest browses with the bar showing (all of Me's pages). A tap on a tab whose stack has pages pushed pops it back to the tab's first page, from that tab or another one: Me opens Me, never the Referrals page left open (`Bar` in `app/(tabs)/_layout.tsx`).
2. **A task or an object opens above the tabs.** The place screen, a reservation, every money task (buying, sending). Money history (tickets, gifts, refunds) and the cards are browsing and stay under Me. They are children of the root stack, so the bar is covered, Back is the header's square and swipe-back is the system's. A tab's first page has no Back (MESITA-6689), and a link can open them from anywhere.
3. **A task opens as a modal.** A one-screen task is one file in a folder with a bare `_layout.tsx`, so the root Stack's screen name exists and its modal and guard apply (Reserve, which draws its own step header; MESITA-6689). A task with steps is a folder with its own `_layout.tsx` stack (sign-in: the ways in, then the code); ✕ closes the whole task. Leaving a task that holds typed input asks to discard it first, with a system alert, whether by ✕, swipe or Android Back.
4. **A transient choice is a window or a sheet.** Categories, Location and Welcome are root routes drawn as a `Window` (a `transparentModal` that fades in over the dimmed screen). Smaller choices (a place's dots menu, Pick places, a picker) are a `Sheet` inside their screen. A window that changes another screen writes to that feature's context, provided at the root: `location` writes to `discovery`'s.
5. **A chip is a search param, never a route.** Home's lens and family chips (Nearby · Popular · Social over the families row), Bookings' Calendar | Upcoming | Past, the ticket kinds. `router.setParams`, so it deep-links and restores.
6. **A param is `[id]` where its folder names the noun** (`place/[id]`, `reservations/[id]`, `wallet/place/[id]`), and is named by its noun where the folder does not (`reserve/[placeId]`, `business/place/[placeId]`, `(tabs)/pay/gift/[token]`).
7. **Shareable objects keep one address on the web and in the app** (`/place/<id>`, `/reservation/<id>`, `/pay/join/<token>`, `/wallet/gift/<token>`, `/pay/receipt/<id>`). On the web (mesita.ai, `apps/web-landing`) `/place/<id>` is the place page, `/g/<token>` the gift card (`/wallet/gift/<token>` redirects there), and `/reservation/<id>`, `/pay/join/<token>` and `/pay/receipt/<id>` are the Get the app page with "This link opens in the Mesita app" ([C1.3](../guest-web/links.md)).
8. **A tap pushes; only Back, ✕ or a finished task pops.** Nothing implements a forward control as a back. A finished task that made something replaces itself with that thing (table below), so the guest sees the result and Back does not return to a spent form.
9. **Every incoming link passes through one file**, `src/app/+native-intent.tsx` (below).

## Incoming links

`+native-intent.tsx` does two things: it rewrites an address to a live route (`readLink` in `features/auth/links.ts`), and it hands the resulting path to `auth` (`rememberTarget(path)`), which keeps it only when the guest is not yet a member. No screen knows about old addresses. A link never acts: its params fill a form, and only a tap sends, reserves or pays.

- **Old guest web addresses.** `links.ts` maps every address the deleted web guest app had to a native screen: `LEGACY` for fixed addresses, `LEGACY_PATTERNS` for ones with an id, the `/pay` and `/wallet` query rows, the `/web` and `/mob` prefixes, the Bookings chips as `/me/bookings?half=`. A printed table QR at `/pay/place/<id>` opens `pay/code`. Each id captured from a link is decoded once and encoded once (`segment()`).
- **Sign-in links.** A `/sign?next=` link keeps its return address: `next` is read as a same-site link and its path is remembered the same way.
- **The three purchases.** Premier's Upgrade (`/place/<id>/upgrade`), Add a place (`/search/add` → `/place/add`, `/search/add/done` → `/place/add-done`) and the guest plan (`/me/plan`, `/place/<id>/reserve` → `/reserve/<id>`) open their native screens, and a Stripe Checkout return (`?refill=`, `?place_create=`, `?pro=1&plan=`) rides along for the screen to settle (`lib/web-return.ts`). `/search/generate?gid=` opens Search with that id. Stripe's own bank-check return (`<scheme>://safepay`) is ignored here and left to Stripe.
- **Business addresses.** `business.mesita.ai/places/<id>/<tab>` maps to `/business/place/<id>/<tab>`.
- **An unknown path.** An `https://mesita.ai` link from outside the app that no rule knows answers `{ kind: "browser" }`, and `+native-intent.tsx` shows that page in the in-app browser, never a blank screen. A `mesita://` link or a bare `next` path the table does not know opens Home.
- **App links.** Three kinds of `https://mesita.ai` address open the app when it is installed: a place (`/place/…`), a ticket (`/me/tickets`, `/me/tickets/…`) and Me › Referrals (`/me/partners`, `/me/referrals`, both the `partners` screen). `app.config.ts` declares them (`APP_LINK_PATHS`) for the preview and production builds only (`ios.associatedDomains` `applinks:mesita.ai`; an Android `https` intent filter with `autoVerify`, one `pathPrefix` each); the development client has its own id and gets neither. The site's association files list the same prefixes (Apple caches them for a day or more) and carry the store app's id, `com.mesita.consumer`, and, for Android, the signing fingerprints ([C1.3](../guest-web/links.md)); they are served only once Pato's Apple Team ID and Android fingerprint are in the landing's env. A ticket and Referrals are Me's pages: a guest who is not signed in lands on sign-in with the path remembered, and the server shows a ticket only to the guest who owns it.

## The tree

```txt
src/app/
  _layout.tsx                         providers, fonts, splash, the root Stack and its guards
  +not-found.tsx
  +native-intent.tsx                  incoming links: rewrites old web addresses, hands the path to auth

  (tabs)/
    _layout.tsx                       Mesita's bar: Home · Search · Pay · Me (Bookings is a Me tile, MESITA-6688); signed out Home · Search · Sign
    (home)/                           in parentheses, so Home answers "/"
      _layout.tsx
      index.tsx                       Home: the Nearby · Popular · Social bar and the families row over one column of place rows
    search/
      _layout.tsx
      index.tsx                       Search: map, bar, results
    pay/
      _layout.tsx
      index.tsx                       the Pay tab (features/pay)
      code.tsx                        the guest's QR, and the bill it opens
      receipt.tsx
      bid.tsx                         Bid Credits: send a bid, the live bid
      gift/[token].tsx                a gift link
    me/
      _layout.tsx                     guards Me's pages: members only, except index
      index.tsx                       Me hub; Bookings is its first tile (MESITA-6688)
      bookings.tsx                    Bookings: Calendar | Upcoming | Past in one screen (?half=calendar|past), under Me's back header
      profile.tsx  plan.tsx  instagram.tsx  phone.tsx  notifications.tsx  tickets.tsx  saved.tsx  settings.tsx
      partners.tsx                    Referrals
      visit.tsx  credit.tsx  gift.tsx  bid.tsx  refunds.tsx
      card.tsx  saved-card.tsx  add-card.tsx
      calendar.tsx  contact.tsx  integrations.tsx  share.tsx  delete.tsx
      reservations.tsx                redirects to /me/bookings

  sign-in/                            modal task
    _layout.tsx
    index.tsx                         the ways in: Apple, Google, phone
    code.tsx                          the SMS code
  onboarding.tsx                      name, sex, year of birth
  welcome.tsx                         sign in or browse
  update.tsx                          this version is too old
  suspended.tsx                       this account is suspended
  categories.tsx                      the families window
  location.tsx                        the location picker
  kit.tsx                             the Business kit, drawn for screenshots

  place/
    _layout.tsx
    add.tsx                           add a place Mesita does not have
    add-done.tsx                      a paid add's return from Checkout
    upgrade.tsx                       find a place to upgrade
    [id]/
      _layout.tsx
      index.tsx                       the place screen
      menu.tsx
      contact.tsx
      offers.tsx
      upgrade.tsx
  reserve/                            modal task, members only
    _layout.tsx                       makes the folder the root Stack's "reserve" screen (MESITA-6689)
    [placeId].tsx                     one screen

  reservations/
    _layout.tsx
    index.tsx                         redirects to /me/bookings
    [id]/
      _layout.tsx
      index.tsx
      reschedule.tsx

  social/
    _layout.tsx
    person.tsx
    report.tsx

  wallet/
    _layout.tsx
    send.tsx                          pick a place, then send
    place/[id]/
      index.tsx                       a place's credits
      buy.tsx                         buy credits (features/pay)
      send.tsx

  business/                           the Business side (A2 §13), any signed-in account
    _layout.tsx  index.tsx  places.tsx  add.tsx  google.tsx  account.tsx
    claim/[placeId].tsx
    place/[placeId]/                  _layout, index and one file per page (profile, general, premier, payments, bids, …, admin)
```

A route file is ten lines: read the params, set the screen options, render the feature's screen.

```ts
// src/app/reserve/[placeId].tsx, in outline
import { useLocalSearchParams } from "expo-router";
import { ReserveScreen } from "@/features/reservations/screens/reserve-screen";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <ReserveScreen placeId={placeId} />;
}
```

Screens take props, never read the router's params themselves, so they render in a test without a navigator.

## Where things land

The root layout sets `(tabs)` as its anchor, so a screen opened cold from a link always has the tabs beneath it and Back lands on Home.

| A finished task | Ends on |
| --- | --- |
| Reserve | The reservation (`reservations/[id]`), replacing the form |
| Buying credits | That place's credits (`wallet/place/[id]`) |
| Paying a bill | The receipt (`(tabs)/pay/receipt`) |
| Sending a gift | The gift's ticket, with the share sheet open |
| Adding a card | Back where it was opened, with the new card chosen |
| A paid add | `place/add-done`, which settles the Checkout return |
| Sign-in, onboarding | The remembered target, or the screen the guest was on |

Each ends with a success haptic. A draft that must survive sign-in lives in its route's search params (Reserve's date, time and party size), and the remembered target keeps them, so signing in from Reserve returns to the same choices.

| When the gate or the member changes | The guest lands on | Kept |
| --- | --- | --- |
| Signs in with nothing remembered | The screen under the sign-in modal | Everything |
| Signs out, or deletes the account | Home, as anonymous | Nothing personal |
| The session dies mid-task (401) | Sign-in, which says "You were signed out. Sign in again." | The path and its params |
| An update is required mid-task | `update`; after it, Home | Server state; the wallet re-read shows the truth |
| Becomes suspended | `suspended` | Nothing |

Who may open what (the gates, the groups, sign-in returns): [6.1 Routing: who may open what](route-access.md).

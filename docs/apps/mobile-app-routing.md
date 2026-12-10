# 6. Routing

The file tree under `src/app` is the route table. Typed routes make every `href` a compile error if the file does not exist. There is no route map file, no path constants and no redirect table.

## Rules

1. **A tab's stack holds what stays under the tab bar.** The tab's own screen and the pages a guest browses with the bar showing (all of Me's pages). A tap on a tab whose stack has pages pushed pops it back to the tab's first page, from that tab or another one: Me opens Me, never the Referrals page left open (MESITA-6532, `Bar` in `app/(tabs)/_layout.tsx`).
2. **A task or an object opens above the tabs.** The place screen, a reservation, every money task (buying, paying, sending, adding a card). Money history (tickets, gifts, refunds) is browsing and stays under Me. They are children of the root stack, so the bar is covered, Back is the header's square and swipe-back is the system's, and a link can open them from anywhere.
3. **A task opens as a modal.** A one-screen task is one file (Reserve: the web's one page of Time, Details and Preview). A task with steps is a folder with its own `_layout.tsx` stack (sign-in: phone, then code); ✕ closes the whole task. Leaving a task that holds typed input asks to discard it first, with a system alert, whether by ✕, swipe or Android Back.
4. **A transient choice is a `formSheet`.** Filters, the location picker, contact, report, a payment-method picker. Never a hand-drawn overlay. A sheet that changes another screen writes to that feature's context, provided at the root: `location` writes to `discovery`'s. Detents: filters and location open at half height and grow to full; contact and the method picker fit their content; report is full height.
5. **A chip is a search param, never a route.** Home's lens and family chips (Nearby · Popular · Social over the families row, MESITA-5176), Upcoming | Past on reservations, the ticket kinds. `router.setParams`, so it deep-links and restores.
6. **A param is `[id]` where its folder names the noun** (`place/[id]`, `reservations/[id]`, `wallet/place/[id]`), and is named by its noun where the folder does not (`reserve/[placeId]`, `business/place/[placeId]`, `(tabs)/pay/gift/[token]`).
7. **Shareable objects keep the web's address** (`/place/<id>`, `/reservation/<id>`, `/pay/join/<token>`, `/wallet/gift/<token>`, `/pay/receipt/<id>`), so one link works in the browser and in the app. Everything else is free to be clean. On the web ([mesita.ai](http://mesita.ai), web-landing, wave J) `/place/<id>` is the place page, `/g/<token>` the gift card (`/wallet/gift/<token>` redirects there), and `/reservation/<id>`, `/pay/join/<token>` and `/pay/receipt/<id>` are the Get the app page with "This link opens in the Mesita app" ([C1.3](landing-links.md)).
8. **A tap pushes; only Back, ✕ or a finished task pops.** Pato's rule on the web (MESITA-4601) is the native default; nothing implements a forward control as a back. A finished task that made something replaces itself with that thing (table below), so the guest sees the result and Back does not return to a spent form.
9. **Every incoming link passes through one file**, `src/app/+native-intent.tsx`. It does two things: it rewrites an old web address to a live route (a printed table QR at `/pay/place/<id>` opens `pay/code`), and it hands the resulting path to `auth` (`rememberTarget(path)`), which keeps it only when the guest is not yet a member. A `/sign?next=` link keeps its return address: `next` is read as a same-site link and its path is remembered the same way. Each id captured from a link is decoded once and encoded once (`segment()` in `links.ts`). No screen knows about old addresses. A link never acts: its params fill a form, and only a tap sends, reserves or pays. Since web-consumer is gone (MESITA-6289) every old guest address on `mesita.ai` maps to a native screen: `links.ts` carries the web's whole `legacy-redirects.ts` table (`LEGACY` for fixed addresses, `LEGACY_PATTERNS` for ones with an id, the `/pay` and `/wallet` query rows, the `/web` and `/mob` prefixes, the Bookings chips as `/bookings?half=`), and a path it still does not know opens Home (MESITA-6292; the `open` route is deleted), except an `https://mesita.ai` link from outside the app: the guest web is back (wave J), so `readLink` answers `{ kind: "browser" }` and `+native-intent.tsx` shows that page in the in-app browser, never a blank screen (MESITA-6557). A `mesita://` link or a bare `next` path still falls back to Home. A page that sells something digital never reaches the in-app browser (MESITA-5885, App Store review): `/place/<id>/upgrade` opens the native place, the web's reserve page `/place/<id>/reserve` (its hidden Mesita One step) opens the native `/reserve/<id>` without `pro`, `/search/add` opens the native `/place/add`, `/search/generate?gid=` opens Search with that id, and Add a place's Stripe return `/search/add/done` and any page under Upgrade, Add a place or `/me/plan` are ignored (`WEB_PURCHASE` in `links.ts`). Stripe's own return link is ignored here and left to Stripe. **App links (MESITA-6557).** Three kinds of `https://mesita.ai` address open the app when it is installed: a place (`/place/…`), a ticket (`/me/tickets`, `/me/tickets/…`) and Me › Referrals (`/me/partners`, `/me/referrals`, both the `partners` screen). `app.config.ts` declares them for the preview and production builds only (`ios.associatedDomains` `applinks:mesita.ai`; an Android `https` intent filter with `autoVerify`, one `pathPrefix` each); the development client has its own id and gets neither. The site's association files list the same stable prefixes once (Apple caches them for a day or more) and carry the store app's id, `com.mesita.consumer`, and, for Android, the signing fingerprints ([C1.3](landing-links.md)). A ticket and Referrals are Me's pages: a guest who is not signed in lands on sign-in with the path remembered, and the server shows a ticket only to the guest who owns it. Nothing works on a phone until Pato's Apple Team ID and Android fingerprint are in the landing's env and the next native build ships (MESITA-5843, MESITA-6409).

## The tree

```txt
src/app/
  _layout.tsx                         providers, fonts, splash, the root Stack and its guards
  +not-found.tsx
  +native-intent.tsx                  incoming links: rewrites old web addresses, hands the path to auth

  (tabs)/
    _layout.tsx                       Mesita's bar: Home · Search · Pay · Bookings · Me; signed out Home · Search · Sign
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
      gift/[token].tsx                a gift link
    bookings/
      _layout.tsx
      index.tsx                       Bookings: Calendar | Upcoming | Past in one screen (?half=calendar|past); signed out goes to /me
    me/
      _layout.tsx                     guards Me's pages: members only, except index
      index.tsx                       Me hub
      profile.tsx  plan.tsx  instagram.tsx  phone.tsx  notifications.tsx  tickets.tsx  saved.tsx  settings.tsx
      partners.tsx                    Referrals
      visit.tsx  credit.tsx  gift.tsx  refunds.tsx
      card.tsx  saved-card.tsx  add-card.tsx
      calendar.tsx  contact.tsx  integrations.tsx  share.tsx  delete.tsx
      reservations.tsx                redirects to /bookings

  sign-in/                            modal task
    _layout.tsx
    index.tsx                         phone
    code.tsx                          the SMS code
  onboarding.tsx                      name, sex, year of birth
  welcome.tsx                         sign in or browse
  update.tsx                          this version is too old
  suspended.tsx                       this account is suspended
  categories.tsx                      the families window
  location.tsx                        the location picker
  kit.tsx                             the Business kit, drawn for screenshots (MESITA-6350)

  place/
    _layout.tsx
    add.tsx                           add a place Mesita does not have
    add-done.tsx
    upgrade.tsx                       find a place to upgrade
    [id]/
      _layout.tsx
      index.tsx                       the place screen
      menu.tsx
      contact.tsx
      offers.tsx
      upgrade.tsx
  reserve/[placeId].tsx               modal task, one screen

  reservations/
    _layout.tsx
    index.tsx                         redirects to /bookings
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

  business/                           the Business side (A2 §13), members only
    _layout.tsx  index.tsx  places.tsx  add.tsx  google.tsx  account.tsx
    claim/[placeId].tsx
    place/[placeId]/                  _layout, index and one file per page (profile, general, premier, payments, …, admin)
```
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
| Sign-in, onboarding | The remembered target, or the screen the guest was on |

Each ends with a success haptic. A draft that must survive sign-in lives in its route's search params (Reserve's date, time and party size), and the remembered target keeps them, so signing in from Reserve returns to the same choices.

| When the gate or the member changes | The guest lands on | Kept |
| --- | --- | --- |
| Signs in with nothing remembered | The screen under the sign-in modal | Everything |
| Signs out, or deletes the account | Home, as anonymous | Nothing personal |
| The session dies mid-task (401) | Sign-in, which says "You were signed out. Sign in again." | The path and its params |
| An update is required mid-task | `update`; after it, Home | Server state; the wallet re-read shows the truth |
| Becomes suspended | `suspended` | Nothing |

Who may open what (the gates, the groups, sign-in returns): [6.1 Routing: who may open what](mobile-app-route-access.md).

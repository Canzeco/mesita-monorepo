# Routing

The file tree under `consumer/src/app` is the route table: one file is one address, and typed routes make a wrong `href` a compile error. The tabs hold their own first pages and Me's; every other page opens above the tabs and slides in from the right; every incoming link passes through one file. This page gives the rules, the tree, how links arrive and where a finished task lands. Who may open which screen is [Routing: who may open what](route-access.md).

## The rules

0. **Every page slides in from the right, and nothing rises from the bottom** (Pato, 2026-12-16, MESITA-7135). A route takes the stack's own push: no route sets `presentation` or `animation`, except the small windows and sign-in, which fade. A full-screen `Sheet` (`components/sheet.tsx`) slides the same way. A small card over the dimmed screen fades. The stock share sheet and Stripe's own sheets are the system's.
1. **A tab's stack holds what stays under the tab bar.** The tab's screen and the pages browsed with the bar showing (all of Me's pages). A tap on a tab whose stack has pages pushed pops it back to its first page, from that tab or another: Me opens Me, never the Referrals page left open (`Bar` in `app/(tabs)/_layout.tsx`). The bar also puts a tab's own page beneath a nested page that a link or a push opened alone, so both the tap and Back reach it (MESITA-7172).
2. **A task or an object opens above the tabs.** The place screen, a reservation, everything Pay opens (`pay/`: Method, the place lists, the QR, Bid Credits) and every ticket (`tickets/`). Pay opens these from its tab and so do a place, a push and Me, so they belong to no tab: Back returns to whoever opened them. Above-the-tabs screens are children of the root stack: the bar is covered, Back is the header's square, swipe-back is the system's, and a link can open them from anywhere. A tab's own page (its index) shows no Back, since `canGoBack()` would reach into the tab bar (MESITA-6689); any other page has one, even first in its stack, so Me › Referrals › Back returns to Me (MESITA-6724).
3. **A folder is one root screen.** Each root folder has its own `_layout.tsx` stack, so the root Stack's screen name exists and its guard applies once to the whole folder (`pay`, `tickets`, `reserve`, sign-in). Leaving a task that holds typed input asks to discard it first, by ✕, swipe or Android Back.
4. **A passing choice is a window or a sheet.** Categories and Add card are root routes drawn as a window (a `transparentModal` fading in over the dimmed screen). Location is not one: its two pages, Location and Save an address, carry the drawn header and Back ([Home, Search and the cards](home-search-cards.md)). Smaller choices (a place's dots menu, Pick places, a picker) are a `Sheet` inside their screen. A screen that changes another writes to that feature's context, provided at the root: Location writes to `discovery`'s.
5. **A chip is a search param, never a route.** Home's lens and family chips, the ticket kinds (`?tab=`). So it deep-links and restores.
6. **A param is `[id]` where its folder names the noun** (`place/[id]`, `reservations/[id]`, `wallet/place/[id]`), and is named by its noun where the folder does not (`reserve/[placeId]`, `business/place/[placeId]`, `pay/gift/[token]`).
7. **Shareable objects keep one address on the web and in the app:** `/place/<id>`, `/reservation/<id>`, `/pay/join/<token>`, `/wallet/gift/<token>`, `/pay/receipt/<id>`. What mesita.ai shows at each is [Guest web › links](../guest-web/links.md); every shared link, with the app and without it, is [Links](../links/README.md).
8. **A tap pushes; only Back, ✕ or a finished task pops.** A finished task that made something replaces itself with that thing, so Back never returns to a spent form.
9. **Every incoming link passes through one file**, `consumer/src/app/+native-intent.tsx`.

## Incoming links

`+native-intent.tsx` rewrites an address to a live route (`readLink` in `features/auth/links.ts`) and hands the path to `auth` (`rememberTarget`), which keeps it only while the guest is not yet a member. No screen knows about old addresses. A link never acts: its params fill a form, and only a tap sends, reserves or pays.

- **Old web addresses.** `links.ts` maps every address the old web guest app had to a native screen: `LEGACY` for fixed addresses, `LEGACY_PATTERNS` for ones with an id, `MOVED` for the app's own older addresses (`/me/tickets`, `/me/visit`, `/me/card`, `/pay/receipt` and their like, which old pushes, notices and shared links still carry; the query is kept), the `/pay` and `/wallet` query forms, the `/web` and `/mob` prefixes. A printed table QR at `/pay/place/<id>` opens `pay/code`. Each captured id is decoded once and encoded once (`segment()`).
- **Sign-in links.** `/sign?next=` keeps its return address: `next` is read as a same-site link and remembered.
- **Purchases that leave the app.** Premier's Upgrade (`/place/<id>/upgrade`), Add a place (`/search/add` → `/place/add`, `/search/add/done` → `/place/add-done`) and the guest plan (`/me/plan`) open their native screens, and a Stripe Checkout return (`?refill=`, `?place_create=`, `?pro=1&plan=`) rides along for the screen to settle (`lib/web-return.ts`). `/search/generate?gid=` opens that place's Add page. Stripe's bank-check return (`<scheme>://safepay`) is left to Stripe.
- **Business addresses.** A business.mesita.ai link opens in Mesita's browser. In Mesita Business (`readBusinessLink`), `business.mesita.ai/places/<id>/<tab>` maps to `/business/place/<id>/<tab>`, `/money` to `card-payments`; the web's Activity addresses, `/places/<id>/activity/<tab>`, are first read as `/places/<id>/<tab>` (`flatActivityLink`, called by Business's `+native-intent.tsx`), since the phone's routes stay one level deep ([Two apps](two-apps.md)).
- **Unknown paths.** An `https://mesita.ai` link from outside that no rule knows opens that page in the in-app browser, never a blank screen. An unknown `mesita://` link or bare `next` path opens Home.
- **App links (Android only for now).** Five `https://mesita.ai` prefixes open the installed app: `/place/`, `/g/` (a gift, MESITA-6907), `/me/tickets`, `/me/partners` and `/me/referrals` (Mesita's `links` row in `shared/app-config.js`; both Referrals paths open the `partners` screen, a gift opens `pay/gift/[token]`). A referral link, `/r/<CODE>`, is not one: it opens the web. Only preview and production Android builds declare them (an `autoVerify` intent filter); the development client has its own id. mesita.ai serves the two association files with the same prefixes ([Guest web › links](../guest-web/links.md#the-apps-association-files)). A build declares the prefixes it was made with, so `/g/` waits for the next native build. A ticket, a gift and Referrals are members' screens, so a signed-out guest lands on sign-in with the path remembered.
- **iPhone: one build with an Apple sign-in.** The iOS app declares no Associated Domains yet, so on an iPhone every https link still opens the web. The capability has to be in the provisioning profile, and the profile EAS holds was made before the app asked for it. EAS renews a profile only while signed in to Apple, which an unattended build (`--non-interactive`) is not; declared before that, every iOS build fails at signing. So, once: the change that turns `ios` on in Mesita's `links` row in `shared/app-config.js` (it adds `applinks:mesita.ai` to the store variant only) is built with `eas build -p ios --profile production` in `consumer/`, in a terminal, without `--non-interactive`, and Pato signs in to Apple when it asks (Apple ID, password, the six-digit code). EAS turns Associated Domains on for `com.mesita.consumer` and renews the profile; every later build runs unattended again.
- **Mesita Mini's links.** Mini declares its own host, `rewards.mesita.ai`, on both platforms, so its first profile carries the capability ([Mesita Mini](two-apps.md#mesita-mini)). The site serves no association files yet, so no https link opens Mini today. What a link opens is `readMiniLink`: a restaurant's printed QR opens Add this card, a gift its claim, one of Mini's own pages itself, anything else the Wallet, and another site's page nothing.

## The tree

```txt
consumer/src/app/
  _layout.tsx                 providers, fonts, splash, the root Stack and its guards
  +native-intent.tsx          every incoming link
  +not-found.tsx
  (tabs)/
    _layout.tsx               the bar: Home · Search · Pay · Me
    (home)/index.tsx          Home (answers "/")
    search/index.tsx          Search: map, bar, results
    pay/index.tsx             the Pay tab
    me/
      _layout.tsx             Me's stack
      index.tsx               Me; Reservations is a tile (MESITA-6716)
      profile plan instagram phone notifications reservations saved settings partners
      contact integrations share delete guarantor feedback
      bookings.tsx            redirects to /me/reservations (MESITA-6959)
      calendar.tsx            redirects to /me/integrations, where the calendars are
  sign-in/                    the only screens signed out: index (the ways in), code (the SMS code)
  onboarding.tsx  update.tsx
  categories.tsx  add-card.tsx                windows (Add card: Stripe's card sheet over the page that asked)
  location/                                   index (Location), save (Save an address)
  ask.tsx                                     Memo (closed today: goes to Search)
  pay/                                        everything Pay opens, over the bar
    places.tsx                                the list of places: ?door=pay (Pay Bill) or prepay (Buy Credits)
    code.tsx                                  the guest's QR, and the bill it opens
    methods.tsx  saved-card.tsx               Payment methods
    bid.tsx  bid-how.tsx                      Bid Credits: send a bid, the live bid; How it works
    gift/[token].tsx                          a gift link
  tickets/
    index.tsx                                 the list, ?tab= picks a filter
    visit  credit  bid  refund  gift  referral  receipt   one ticket of each kind
    report.tsx                                the place did not take my credits (Feedback, about one ticket)
  place/
    add.tsx  add-place.tsx  add-pay.tsx  add-done.tsx  Add a place, its steps and its Checkout return
    [id]/ index menu contact offers upgrade report
  reserve/
    _layout.tsx                               makes the folder the root Stack's "reserve" screen, so its guard applies
    [placeId].tsx                             one screen
  reservations/ index.tsx (→ /me/reservations), [id]/ index reschedule
  social/ person report
  wallet/
    send.tsx                                  pick a place, then send
    place/[id]/ index (Credits) buy send
```

Mesita Mini's tree is its own root too, made of Mesita's screens and four of its own ([Mesita Mini](two-apps.md#mesita-mini)). It has no `/place/[id]` page, no Search, no Social and no list of places; Buy Credits, Reserve and Pay Bill open only for one of the guest's own places:

```txt
mini/src/app/
  _layout.tsx  +native-intent.tsx  +not-found.tsx  sign-in/  onboarding.tsx  update.tsx  add-card.tsx
  (tabs)/                                     Wallet · Buy · Pay · Me
    (wallet)/index.tsx                        the Wallet (answers "/")
    buy/index.tsx                             Buy Credits at one of the guest's places
    pay/index.tsx                             Pay Bill at one of the guest's places
    me/ index profile phone instagram notifications reservations settings contact integrations feedback delete
  scan.tsx                                    the camera, for a place's QR
  place/[id]/ add offers                      Add this card; Buy Credits
  pay/ places (an old address: redirects to Buy or Pay) code methods saved-card gift/[token]
  tickets/ index visit credit gift refund receipt report
  wallet/ send, place/[id]/ index buy send visits
  reserve/[placeId]  reservations/ index, [id]/ index reschedule
```

Mesita Business's tree is its own root ([The phone apps](two-apps.md)):

```txt
business/src/app/
  _layout.tsx  index.tsx  sign-in.tsx  delete-account.tsx  update.tsx  +native-intent.tsx  +not-found.tsx
  kit.tsx                                     the Business kit, for screenshots
  business/                                   the Business frame
    index places add google account claim/[placeId]
    join/[id]
    place/[placeId]/ index profile premier payments/[view] rewards/[view] settings/[view] card past-bids customers views likes bookings reward-events bills vouchers advances gifts payouts card-payments admin/[view]
                     bids visits team general onboard  (redirects, old links)
```

A route file is about ten lines: read the params, set screen options, render the feature's screen.

```ts
// consumer/src/app/reserve/[placeId].tsx, in outline
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <ReserveScreen placeId={placeId} />;
}
```

## Where things land

The root layout anchors `(tabs)`, so a screen opened cold from a link has the tabs beneath it and Back lands on Home.

| A finished task | Ends on |
| --- | --- |
| Reserve | The reservation, replacing the form |
| Buying credits | That place's Credits (`wallet/place/[id]`) |
| Paying a bill | Its receipt |
| Sending a gift | The gift's ticket, with the share sheet open |
| Adding a card | Back where it was opened, the new card chosen |
| A paid Add a place | `place/add-done`, which settles the Checkout return |
| Sign-in, onboarding | The remembered target, or Home |

Each ends with a success haptic. A draft that must survive sign-in lives in its route's search params (Reserve's date, time and party), and the remembered target keeps them.

| When the gate or member changes | The guest lands on | Kept |
| --- | --- | --- |
| Signs in with nothing remembered | Home | Nothing was open |
| Signs out, or deletes the account | Sign-in | Nothing personal |
| The session dies mid-task (401) | Sign-in: "You were signed out. Sign in again." | The path and its params |
| An update is required mid-task | `update`, then Home | Server state; the re-read shows the truth |

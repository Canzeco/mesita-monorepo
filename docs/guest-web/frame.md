# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. On a wide window (`lg`, 1024px up) the frame is a top bar and the page under it; on anything narrower, a tablet included, it is the page and a bottom bar (Pato, 2026-12-15, MESITA-7103: "if the screen is narrow, bottom menu"). The pages' own layouts and the place modal change at `md` (768px). The frame also mounts the modals any page can open: Contact, Reserve, Discounts, Like, and the one that waits for a place just paid for. Narrow or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `lg`: the top bar

`components/guest/shell/TopBar.tsx` is the design system's WebNav (MESITA-7625): an `ink` `#1a0708` 64px band across the window's top (the system's is 60px; every wide page's height is the window less 4rem), sticky, with 15px semibold `on-dark-muted` words, the lit one a `pink-950` capsule with `pink-200` words (Pato, 2026-12-18, MESITA-7442: "try kind dark", "I like D", replacing MESITA-7441's white; earlier: Pato, 2026-12-18, MESITA-7434: "move sidebar menu to the top … sidebar looks no professional", replacing MESITA-7100's side bar; white, MESITA-7441: "that gray and menu look like a 2010s page", replacing MESITA-7435's wine). There is no side menu. It holds the same items on every guest route; the app and investor pages wear it [in white](#the-light-header). Mesita at the left, the phone bar's items (`nav-items.ts`) and For Investors centred in the band, plain words with no icons and no sub-rows, and at the right **EN / ES** (the visitor's language choice, kept a year in the `mesita_lang` cookie; it wins over the device's language) and a pink **Contact** pill (the system's `primary`: `tint` under dark words), which opens the contact window: `openContact()` (`shell/contact.ts`) from any button, one window in the shell (`shell/ContactWindow.tsx`), the investors' form on an investor page ([For Investors](investors.md#getting-in-touch)) and `shell/ContactDialog.tsx` (MESITA-7445) on every other: name (optional), email and message, sent through `consumer-contact-send` to Admin › Reports ([Reports](../admins/reports.md)), then "Message sent" with the address the answer goes to (`decision:` an email until a contact page exists):

- **Mesita**, the M and the word in white: a link to `/discover`;
- **Discover** (a compass), a link to `/discover`;
- **Add** (a plus in a circle), a link to `/add`;
- **Referrals** (a gift), hidden while Referrals is closed (`REFERRALS_OPEN`), a link to `/referrals` ([the page](app-and-business.md#referrals));
- **For Consumers** (a phone), a link to `/consumer-app`;
- **For Businesses** (a shop), a link to `/business-portal`, its own tab in `routes.ts`;
- **For Investors**, a link to `/investors` ([the page](investors.md)), in this bar only: the phone's bottom bar leaves it out (`wideOnly` in `nav-items.ts`; Pato, 2026-12-20, MESITA-7543: "only visible on web").

Items are 40px pills, 15px, white at 80%; a hover lays a faint white pill.

The page you are on is white and semibold on a faint white pill (`bg-white/15`) (`use-lit-tab.ts`, reading `routes.ts`); a place and its pages light Discover. Terms and Privacy are on the photo pages, not in the menu.

### The light header

`/consumer-app`, `/business-portal`, `/investors` and its subpages (Pato, 2026-12-28, MESITA-8114): the same bar in white, with ink words, a grey pill on the page you are on, Contact as plain words, the pink mark and the black wordmark, and a hairline once the page scrolls. It is 72px tall and stays on top. These pages wear it at every width: under `lg` it is 56px with only the mark and Contact, since the bottom bar holds the pages; the language is then the device's or the one chosen before. The page behind a bounce and the browser's `theme-color` are white too (`lightViewport` in `chrome.ts`).

**Referrals on Add** (hidden while Referrals is closed): one slim white pill at the top of Add's photo (`create/ReferralsCard.tsx`): a pink gift, "Know restaurants not on Mesita?", "Earn 50%" and, from `md`, a chevron (on a phone the words are 13px so the line fits). On a phone it sits at the photo's top under the Mesita header, the title and field at the foot; from `md` it is centred above the title. It links `/referrals`. Discover asks too, from `md`: the places column ends with "Your place isn't on Mesita? Add it", which opens `/add`.

A page that fills the window (Discover, also behind a pasted place) takes the window's height less the top bar from `lg` (`WIDE_PAGE_H` in `components/guest/chrome.ts`, `lg:h-[calc(100dvh-4rem)]`) and the height less the bottom bar below it; the photo pages and Add are at least that tall.

## Below `lg`: the bottom bar

One column that copies the phone app. From `md` to `lg` the pages keep their tablet layouts inside it. Each page draws its own header. Every guest page but the place and the pages with [the light header](#the-light-header) shares **the phone's Mesita header** (`PhoneMesitaHeader` in `BrandHeader.tsx`): a 56px `ink` band with white words, the M on a faint white tile and the word Mesita (a link to `/discover`), centred on pages with no control in the header; on Discover the word sits at the left and, below `md`, the city button at its right. The **bottom bar** (`BottomBar.tsx`, items in `nav-items.ts`) has four items of the same width, 25% each (Pato, 2026-12-28, MESITA-8119): **Discover** (`/discover`, the compass), **Add** (`/add`, a plus in a circle), **Consumers** (`/consumer-app`, a phone) and **Businesses** (`/business-portal`, a shop), without the "For" the top bar says; **Referrals** (`/referrals`, a gift) joins after Add while it is open; the bar is `ink` with 11px semibold `on-dark-muted` words (the page's root is `ink` too, so a bounce past the top or bottom shows the bar's colour, never white; the phone app's bar is white), the lit one a `pink-950` circle with a `pink-200` icon, a `pink-200` word and a short `pink-200` bar above it. The phone app's signed-out bar is its twin with **Sign** in App's place ([Routing](../mobile-app/routing.md)). It navigates on finger-down, not on click, so a tap feels instant. It hides wherever `routes.ts` says `bar: false`: on a place and its sub-pages (the place owns the whole screen); from `md`, where a place is a modal, the bar stays under its dim. It also steps aside while the keyboard is up (`use-keyboard-open.ts`): while a field that takes typing has focus, or while the visual viewport is more than 150px shorter than the window. Every text field is 16px on a phone, so iOS does not zoom the page on focus, and the page never zooms on a phone: the guest viewport says `maximum-scale=1, user-scalable=no`, `touch-action: manipulation` on the shell stops double-tap zoom, and `NoPageZoom.tsx` cancels iOS Safari's pinch anywhere outside `[data-map-zoom]` (the Discover map, which still pinches); under 400px the place cards' Reserve and Discounts drop their icons so both words fit.

## Dark bands

The phone's Mesita header and the bottom bar are the system's `ink`, as the wide top bar is, in the WebNav's colours (MESITA-7625; dark plum `#191116` since MESITA-7442, wine before): `on-dark-muted` words, the lit item `pink-200` on `pink-950`, each set by its own classes beside `.guest-web`. The light header is the exception. The browser's `theme-color` is the same `ink` (`GUEST_THEME_COLOR` in `chrome.ts`), so an installed app's title bar is one with the bar, never wine (Pato, MESITA-7155). `.guest-web` (in `src/app/globals.css`) sets ink on its own element and wins over a utility there, so each menu item and the header's Mesita link name their colour themselves.

## The modals' look

Every modal of the frame but the place modal shares one look: `home/LocalDialog` is a white sheet with 24px corners, up to 460px across (760px for the wide Add checkout), over a darker blurred backdrop (`rgba(23,23,23,0.55)`, 6px blur). Add a place's waiting modal draws the same sheet itself, as a bottom sheet on a phone. Its parts live in `components/guest/modal/parts.tsx`: a round close top right (white on a dark top), the grey icon tile, the head (tile, optional tag, a 24px extrabold title, one grey line), the main action (52px, black, or black where the action only closes), the grey second action, black **store pills** (App Store, Google Play, with the Apple and Android marks), the **QR row** (the QR to `mesita.ai/consumer-app` and "On a computer? Scan this with your phone.", from `md` only) and numbered steps on grey discs. Escape or a click outside closes any of them. No modal wears wine: actions, dark tops, chosen tabs and cards and checks are black `#171717`, tiles grey `#f2f2f0`; green says done and red says failed.

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`. There is no Get the app modal: getting the app is the `/consumer-app` page, and a link that asks for the app (Memo's limit line) opens that page.

| Kind | Opened by | What it shows |
| --- | --- | --- |
| `reserve` | Reserve on a card, a Search row or a place | A dark plum top with the place's name and a pink calendar tile; "Reserve at {place} in the app", its line, the app's **Reservations** (its `/consumer-app` listing words), the store pills, the QR row |
| `discounts` | Buy Bonus on a card; Buy Bonus and Credits on a place | The same with a percent tile, "Discounts at {place} are in the app" and **Discounts** |
| `like` | A place's Like | The same with a heart, "Like {place} in the app", "Your likes live in the Mesita app, with the places you want to try next." and **Discovery** |

Until a store address is set, a store pill links nothing (`aria-disabled`, no arrow) and never says Soon. The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

## The place modal

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a plain white modal centred over a light dim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. It appears and closes at once, with no slide, scale or fade, and the page under it (Discover's map) stays sharp, never blurred, and does not move. The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell and its bottom bar.

## Add a place

Every Add opens the `/add` page (Pato, 2026-12-16, MESITA-7174): the menus', Discover's empty-area card (`search/AddPlaceButton.tsx`) and the last row of its places column (`search/SearchListPanel.tsx`). `components/guest/add/AddPlaceDialog.tsx`, the frame's other modal, only takes the way back from Stripe, on any guest page. The flow is [Add a place on the web](add-a-place.md).

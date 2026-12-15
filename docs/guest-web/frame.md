# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. On a wide window (`lg`, 1024px up) the frame is a wine side bar at the left and the page beside it; on anything narrower, a tablet included, it is the page and a bottom bar (Pato, 2026-12-15, MESITA-7103: "if the screen is narrow, bottom menu"). The pages' own layouts and the place modal change at `md` (768px). The frame also mounts the modals any page can open: Get the app, Reserve, Discounts, Like, Bid Credits' Coming soon, and Add a place. Narrow or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `lg`: the side bar

`components/guest/shell/SideBar.tsx` draws a wine `#940543` column down the window's left, sticky, the window's height, with white words (Pato, 2026-12-15, MESITA-7100). There is no top menu. It is the same on every guest route, `/business` included: Mesita at the top, then the phone bar's five items (`nav-items.ts`), plain links with no sub-rows:

- **Mesita**, the white M straight on the wine and the word: a link to `/`;
- **Discover** (a compass), a link to `/`;
- **Add** (a plus in a circle), a link to `/add`;
- **Referrals** (a gift), a link to `/referrals` ([the page](app-and-business.md#referrals));
- **Consumers** (a phone with the smile inside, `icons/phone-apps.tsx`), a link to `/app`;
- **Businesses** (a phone with a shop inside), a link to `/business`, its own tab in `routes.ts`.

It is 232px wide, each icon beside its word. There is no narrower side bar.

The page you are on is bold on a faint white pill with a thicker icon (`use-lit-tab.ts`, reading `routes.ts`). Terms and Privacy are on the photo pages, not in the menu.

**Referrals on Add:** one slim glass pill at the top of Add's photo (`create/ReferralsCard.tsx`): a wine gift, "Know restaurants not on Mesita?", "Earn 50%" and, from `md`, a chevron (on a phone the words are 13px so the line fits). On a phone it sits at the photo's top under the Mesita header, the title and field at the foot; from `md` it is centred above the title. It links `/referrals`. Discover has no Add bar.

The Add a place modal opens from Discover's empty-area card. A page that fills the window (Discover, also behind a pasted place) takes the window's whole height from `lg` (`WIDE_PAGE_H` in `components/guest/chrome.ts`, `lg:h-dvh`) and the height less the bottom bar below it; the photo pages and Add are at least that tall.

## Below `lg`: the bottom bar

One column that copies the phone app. From `md` to `lg` the pages keep their tablet layouts inside it. Each page draws its own header. Every guest page but the place and the two app pages (which draw their own header naming the app and how to download it) shares **the phone's Mesita header** (`PhoneMesitaHeader` in `BrandHeader.tsx`): a wine `#940543` 56px band with white words, the M on a faint white tile and the word Mesita (a link to `/`), centred on pages with no control in the header; on Discover the word sits at the left and, below `md`, the city button at its right. The **bottom bar** (`BottomBar.tsx`, items in `nav-items.ts`) has five items, the side bar's own: **Discover** (`/`, the compass), **Add** (`/add`, a plus in a circle), **Referrals** (`/referrals`, a gift), **Consumers** (`/app`, a phone with the smile) and **Businesses** (`/business`, a phone with a shop); the bar is wine `#940543` with white words (the page's root is wine too, so a bounce past the top or bottom shows wine, never white; the phone app's bar is white), the lit one a white circle with a wine icon and a short white bar above it. The phone app's signed-out bar is its twin with **Sign** in App's place ([Routing](../mobile-app/routing.md)). It navigates on finger-down, not on click, so a tap feels instant. It hides wherever `routes.ts` says `bar: false`: on a place and its sub-pages (the place owns the whole screen); from `md`, where a place is a modal, the bar stays under its dim. It also steps aside while the keyboard is up (`use-keyboard-open.ts`): while a field that takes typing has focus, or while the visual viewport is more than 150px shorter than the window. Every text field is 16px on a phone, so iOS does not zoom the page on focus, and the page never zooms on a phone: the guest viewport says `maximum-scale=1, user-scalable=no`, `touch-action: manipulation` on the shell stops double-tap zoom, and `NoPageZoom.tsx` cancels iOS Safari's pinch anywhere outside `[data-map-zoom]` (the Discover map, which still pinches); under 400px the place cards' Reserve and Discounts drop their icons so both words fit.

## Wine bands

The side bar, the phone's Mesita header, the two app pages' phone headers and the bottom bar are all wine `#940543` with white words, each set by its own classes beside `.guest-web` (there is no shared band class). The guest layout sets the browser's `theme-color` to the same wine (`GUEST_PINK` in `chrome.ts`), so a phone browser's chrome and an installed app's title bar run into the wine header and menus. `.guest-web` (in `src/app/globals.css`) sets ink on its own element and wins over a utility there, so each menu item and the header's Mesita link name their white themselves.

## The modals' look

Every modal of the frame but the place modal shares one look: `home/LocalDialog` is a white sheet with 24px corners, up to 460px across (760px for the wide Add checkout), over a darker blurred backdrop (`rgba(23,23,23,0.55)`, 6px blur). The Add a place modal draws the same sheet itself, as a bottom sheet on a phone. Its parts live in `components/guest/modal/parts.tsx`: a round close top right (white on a black top), the grey icon tile, the head (tile, optional tag, a 24px extrabold title, one grey line), the main action (52px, black, or black where the action only closes), the grey second action, black **store pills** (App Store, Google Play, with the Apple and Android marks), the **QR row** (the QR to `mesita.ai/app` and "On a computer? Scan this with your phone.", from `md` only) and numbered steps on grey discs. Escape or a click outside closes any of them. No modal wears wine: actions, dark tops, chosen tabs and cards and checks are black `#171717`, tiles grey `#f2f2f0`; green says done and red says failed; Bid Credits stays blue.

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`.

| Kind | Opened by | What it shows |
| --- | --- | --- |
| `app` | The store buttons of `/app` and `/business` before launch | The head ("Get the Mesita apps", "Two apps: one to go out, one to run your place."), then a card per app: **Mesita · Consumer App** ("Discover more and pay less.") and **Mesita Business · Business App** (the menu's names), each a black tile and its own store pills; Mesita Business's stores read `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` under the same rules ([The app pages](app-and-business.md)). Then the QR row |
| `reserve` | Reserve on a card, a Search row or a place | A black top with the place's name and a calendar tile; "Reserve at {place} in the app", its line, the app's **Reservations Agent** (its `/app` listing words), the store pills, the QR row |
| `discounts` | Discounts on a card or a Search row; a place's Buy Credits and Credits | The same with a percent tile, "Discounts at {place} are in the app" and **Discount Credits** |
| `like` | A place's Like | The same with a heart, "Like {place} in the app", "Your likes live in the Mesita app, with the places you want to try next." and **Global Discovery** |

Until a store address is set, a store pill links nothing (`aria-disabled`, no arrow) and never says Soon. The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

**Bid Credits, coming soon** (`bids/BidSoonDialog.tsx`, mounted in the shell beside AppDialogs; [A place on the web](place.md)) is the same sheet in Bids' blue `#2563EB`, the one exception to the black modals: a blue Coming soon tag over the head, a blue box with the bonus falling in one straight line from 50% now to 20% at 1 hour in white, five numbered steps and a blue Got it.

## The place modal

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a plain white modal centred over a light dim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. It appears and closes at once, with no slide, scale or fade, and the page under it (Discover's map) stays sharp, never blurred, and does not move. The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell and its bottom bar.

## Add a place

`components/guest/add/AddPlaceDialog.tsx` is the frame's other modal, opened by `openAddPlace()` (`add/open-add-place.ts`); its one caller is Discover's empty-area card (`search/AddPlaceButton.tsx`). It also takes the way back from Stripe on any guest page, `/add` included. Its flow is [Add a place on the web](add-a-place.md).

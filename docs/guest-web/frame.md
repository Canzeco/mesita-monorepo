# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. From tablet width up (`md`, 768px) the frame is a wine top menu across the window and the page under it; on a phone it is the page and a bottom bar. The frame also mounts the modals any page can open: Get the app, Referrals, Reserve, Discounts, and Add a place. Phone or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `md`: the top menu

`components/guest/shell/TopBar.tsx` draws a 72px wine `#940543` bar across the window's top, sticky, with white words (wine since MESITA-6891, Pato 2026-12-14: "make the menu wine color … only on web. keep it white on mobile": `apps/mobile`'s bar stays white) (MESITA-6886, Pato: "don't include mini shit. use top menu", then "Discover, Create, Consumer App, Business App. FOUR ITEMS" (canvas F and G); it replaced MESITA-6884's side menu). It is the same on every guest route, `/business` included. Mesita and the four items sit together in the bar's centre, plain links with no dropdowns and no sub-rows:

- **Mesita**, the white M straight on the wine bar and the word: a link to `/`;
- **Discover** (a compass), a link to `/`;
- **Add** (a plus in a circle), a link to `/add`, which holds Referrals too (below);
- **Consumers** (a phone with the smile inside, `icons/phone-apps.tsx`; named so and drawn in a phone since MESITA-6984, Pato: "put the happy face and the business inside a mobile"; Consumer App before), a link to `/app`;
- **Businesses** (a phone with a shop inside; Business App before), a link to `/business`, its own tab in `routes.ts`.

The page you are on is bold on a faint white pill with a thicker icon (`use-lit-tab.ts`, reading `routes.ts`). Terms and Privacy are on the photo pages, not in the menu.

**Referrals on Add** (MESITA-6888, Pato: "create a place that also contains the referrals on top"; MESITA-6886 had drawn the Referrals photo block under the page): one slim glass pill at the top of Add's photo (`create/ReferralsCard.tsx`, MESITA-6898, Pato: "make this page cleaner"; it was a white card with the referrals photo, the deal and where the code lives): a wine gift, "Know restaurants not on Mesita?", "Earn 50%" and, from `md`, a chevron (on a phone the words are 13px so the line fits, MESITA-6899). On a phone it sits at the photo's top under the Mesita header, the title and field at the foot; from `md` it is centred above the title. It opens the Referrals modal (MESITA-6900; it opened a `/referrals` page before). Discover has no Add bar (MESITA-6880's `CreateBar` is deleted).


The Add a place modal opens from Discover. A page that fills the window (Discover, also behind a pasted place) takes the window's height less the bar (`WIDE_PAGE_H` in `components/guest/chrome.ts`, `md:h-[calc(100dvh-72px)]`); the photo pages and Add are at least that tall.

## Below `md`: the phone frame

One column that copies the phone app. Each page draws its own header. Every guest page but the place and the two app pages (which draw their own header naming the app and how to download it, MESITA-6984) shares **the phone's Mesita header** (`PhoneMesitaHeader` in `BrandHeader.tsx`, MESITA-6847): a wine `#940543` 56px band with white words (white until MESITA-6921, Pato: "add mesita header … but red"), the M on a faint white tile and the word Mesita in white, centred on pages with no control in the header (MESITA-6927, Pato: "header text white, and centralized"; on Discover the city button keeps it at the left) and the word Mesita (a link to `/`), and on Discover the city button at its right. The **bottom bar** (`BottomBar.tsx`, items in `nav-items.ts`) has four items, the top menu's own (MESITA-6886): **Discover** (`/`, the compass), **Add** (`/add`, a plus in a circle, with Referrals inside as a modal), **Consumers** (`/app`, a phone with the smile) and **Businesses** (`/business`, a phone with a shop; Consumer App and Business App until MESITA-6984) (MESITA-6826 had three, Discover · Add · App; Discover first since MESITA-6843); the bar is wine `#940543` with white words (the page's root is wine too, so a bounce past the top or bottom shows wine, never white, MESITA-6916; MESITA-6891; the phone app's stays white), the lit one a white circle with a wine icon and a short white bar above it. The phone app's signed-out bar is its twin with **Sign** in App's place ([Routing](../mobile-app/routing.md)). It navigates on finger-down, not on click, so a tap feels instant. It hides wherever `routes.ts` says `bar: false`: on a place and its sub-pages (the place owns the whole screen). It also steps aside while the keyboard is up (`use-keyboard-open.ts`, MESITA-6848): while a field that takes typing has focus, or while the visual viewport is more than 150px shorter than the window. Every text field is 16px on a phone, so iOS does not zoom the page on focus, and the page never zooms on a phone (MESITA-6849): the guest viewport says `maximum-scale=1, user-scalable=no`, `touch-action: manipulation` on the shell stops double-tap zoom, and `NoPageZoom.tsx` cancels iOS Safari's pinch anywhere outside `[data-map-zoom]` (the Discover map, which still pinches); under 400px the place cards' Reserve and Discounts drop their icons so both words fit.

## White bands

Every guest header band and the phone header wear the `.guest-dark` class from `src/app/globals.css`. Despite its name it makes a band white with ink words, grey muted words and a hairline edge. The guest layout sets the browser's `theme-color` to wine (`GUEST_PINK` in `chrome.ts`, white MESITA-6686 to MESITA-6921), so a phone browser's chrome and an installed app's title bar run into the wine header and menus. `.guest-web` sets ink on its own element and wins over a utility there, so each menu item names its white itself. The one coloured header left is `/business`'s phone header, wine `#940543` ([The Consumers and Referrals pages, Mesita Business and the legal pages](app-and-business.md)).

## The modals' look

Every modal of the frame shares one look (MESITA-6946, Pato on the Design canvas's Modals row: "now build all the modals in the guest app"; the place modal itself stays as it was): `home/LocalDialog` is a white sheet with 24px corners, up to 460px across (760px for the wide Add checkout), over a darker blurred backdrop (`rgba(23,23,23,0.55)`, 6px blur). Its parts live in `components/guest/modal/parts.tsx`: a round close top right (white on a black top), the grey icon tile, the head (tile, optional tag, a 24px extrabold title, one grey line), the main action (52px, black, or black where the action only closes), the grey second action, black **store pills** (App Store, Google Play, with the Apple and Android marks), the **QR row** (the QR to `mesita.ai/app` and "On a computer? Scan this with your phone.", from `md` only) and numbered steps on grey discs. Escape or a click outside closes any of them. No modal wears wine (MESITA-6952, Pato: "don't use that wine ugly ass color on the modals"): actions, dark tops, chosen tabs and cards and checks are black `#171717`, tiles grey `#f2f2f0`; green says done and red says failed; Bid Credits stays blue.

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`.

| Kind | Opened by | What it shows |
| --- | --- | --- |
| `app` | The store buttons of `/app` and `/business` before launch | The head ("Get the Mesita apps", "Two apps: one to go out, one to run your place."), then a card per app (MESITA-6841): **Mesita · Consumer App** ("Discover more and pay less.") and **Mesita Business · Business App** (the menu's names, MESITA-6930), each a black tile and its own store pills; Mesita Business's stores read `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` under the same rules ([The app pages](app-and-business.md)). Then the QR row |
| `referrals` | Add's Referrals pill (MESITA-6900), and `/add?referrals`, where `/referrals` lands | A black top: Referrals, "Earn 50%", and the deal (restaurants brought with your code pay 20% less and you get 50% of what they pay, MESITA-6917). Then three steps (Share your code · They add their place · You earn 50%), "Your code lives in the Mesita app, under Referrals." and the store pills |
| `reserve` | Reserve on a card, a Search row or a place | A black top with the place's name and a calendar tile; "Reserve at {place} in the app", its line, the app's **Reservations Agent** (its `/app` listing words), the store pills, the QR row |
| `discounts` | Discounts on a card or a Search row; a place's Buy Credits and Credits | The same with a percent tile, "Discounts at {place} are in the app" and **Discount Credits** |
| `like` | A place's Like (MESITA-6946; it opened `app` before) | The same with a heart, "Like {place} in the app", "Your likes live in the Mesita app, with the places you want to try next." and **Global Discovery** |

Until a store address is set, a store pill links nothing (`aria-disabled`, no arrow) and never says Soon (MESITA-6828). Referrals is this modal; there is no Referrals page (MESITA-6900). The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

**Bid Credits, coming soon** (`bids/BidSoonDialog.tsx`, mounted in the shell beside AppDialogs; [A place on the web](place.md)) is the same sheet in Bids' blue `#2563EB`, the one exception to the black modals (MESITA-6955, Pato: "bids must actually be blue"): a blue Coming soon tag over the head, a blue box with the bonus falling in one straight line from 50% now to 20% at 1 hour in white (MESITA-6953), five numbered steps and a blue Got it.

## The place modal

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a plain white modal centred over a light dim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. It appears and closes at once, with no slide, scale or fade, and the page under it (Discover's map, or the card grid) stays sharp, never blurred, and does not move (MESITA-6864). The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell and its bottom bar.

## Add a place

`components/guest/add/AddPlaceDialog.tsx` is the frame's other modal, opened by `openAddPlace()` (`add/open-add-place.ts`) from `/business`, Discover's empty-area card and the card grid's Your place tile. It also takes the way back from Stripe on any guest page, `/add` included. Its flow is [Add a place on the web](add-a-place.md).

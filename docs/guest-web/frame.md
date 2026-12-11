# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. From tablet width up (`md`, 768px) the frame is a white side menu at the left and the page beside it; on a phone it is the page and a bottom bar. The frame also mounts the modals any page can open: Get the app, Referrals, Reserve, Discounts, and Add a place. Phone or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `md`: the side menu

`components/guest/shell/TopBar.tsx` (the file keeps an older name) draws a 244px white column down the window's left, sticky and the window's height, with a `#ebebeb` hairline at its right. It is the same on every guest route, `/business` included. It is meant to feel like Instagram's side menu.

- **At the top**, the black Mesita mark and the word "Mesita", a link to `/`.
- **In the middle**, four rows, each a 26px thin line icon and a word:
  - **Discover** (a compass), a link to `/`;
  - **Business** (a shop), a link to `/business`;
  - **Referrals** (a gift), opens the Referrals modal;
  - **Get the app** (a download arrow), opens the Get the app modal.
- **The page you are on** is bold, with a thicker icon; there is no filled pill. Discover is lit on Discover and on a place; Business on `/business`. `use-lit-tab.ts` decides, reading `routes.ts`.

Add a place is not in the menu; it is on `/business` and `/app`. A page that fills the window (Discover, the card grid behind a pasted place) takes the window's full height beside the menu (`WIDE_PAGE_H` in `components/guest/chrome.ts`).

## Below `md`: the phone frame

One column that copies the phone app. Each page draws its own header (Discover's map has none: its search field floats over the map). The **bottom bar** (`BottomBar.tsx`, items in `nav-items.ts`) has two items, **Discover** (`/`) and **App** (`/app`); the lit one is an ink circle with a white icon and a short bar above it. It navigates on finger-down, not on click, so a tap feels instant. It hides wherever `routes.ts` says `bar: false`: on a place and its sub-pages (the place owns the whole screen) and on `/business`, which has its own header.

## White bands

Every guest header band, the phone header and the bottom bar wear the `.guest-dark` class from `src/app/globals.css`. Despite its name it makes a band white with ink words, grey muted words and a hairline edge. The guest layout sets the browser's `theme-color` to white (`GUEST_PINK` in `chrome.ts`), so a phone browser's chrome and an installed app's title bar run into the white bands. The one coloured header left is `/business`'s phone header, wine `#940543` ([The App page, Mesita Business and the legal pages](app-and-business.md)).

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`. It is one floating card (`home/LocalDialog`): a plum top (`--brand-pink-950`) holding the title, one line, a close button and the two store boxes (Mesita for iPhone, Mesita for Android, from `AppDownload.tsx`), then a white foot. Escape or a click outside closes it.

| Kind | Opened by | Title and line | Foot |
| --- | --- | --- | --- |
| `app` | Get the app in the menu; a card's Like | "Get the Mesita app" | The QR to `mesita.ai/app` and "scan" line, from `md` only |
| `referrals` | Referrals in the menu | "Earn 50%": restaurants brought with your code pay 10% less and you get 50% of what they pay | "Your code lives in the Mesita app, under Referrals." |
| `reserve` | A card's red Reserve | "Reserve at {place} in the app" | The QR, from `md` |
| `discounts` | A card's green Discounts | "Discounts at {place} are in the app" | The QR, from `md` |

Until a store address is set, each store box wears a white "Soon" pill and links nothing ([The App page](app-and-business.md#app)). The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

The place screen's own app buttons (Like, Reserve, Buy Credits, Bid Credits) do not use these modals: they open the `/app` page with a full load ([A place on the web](place.md)).

## The place modal

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a white panel centred over a dark scrim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. The page under it (Discover's map, or the card grid) does not move. The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell and its bottom bar.

## Add a place

`components/guest/add/AddPlaceDialog.tsx` is the frame's other modal, opened by `openAddPlace()` (`add/open-add-place.ts`) from `/business`, `/app` and Discover's empty-area card. Its flow is [Add a place on the web](add-a-place.md).

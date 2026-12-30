# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. On a wide window (`lg`, 1024px up) the frame is a top bar and the page under it; on anything narrower, a tablet included, it is the page and a bottom bar (Pato, 2026-12-15, MESITA-7103: "if the screen is narrow, bottom menu"). The pages' own layouts and the place modal change at `md` (768px). The frame also mounts the modals any page can open: Contact, Reserve, Discounts, Like, and the one that waits for a place just paid for. Narrow or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `lg`: the top bar

`components/guest/shell/TopBar.tsx` is the design system's WebNav (MESITA-7625): an `ink` `#1a0708` 64px band across the window's top (the system's is 60px; every wide page's height is the window less 4rem), sticky, with 15px semibold `on-dark-muted` words, the lit one a `pink-950` capsule with `pink-200` words (Pato, 2026-12-18, MESITA-7442: "try kind dark", "I like D", replacing MESITA-7441's white; earlier: Pato, 2026-12-18, MESITA-7434: "move sidebar menu to the top … sidebar looks no professional", replacing MESITA-7100's side bar; white, MESITA-7441: "that gray and menu look like a 2010s page", replacing MESITA-7435's wine). There is no side menu. It is the same black bar, with the same items and no Contact (Pato, 2026-12-29, MESITA-8135: "use same header always"), on every guest route, the Mesita page and its theses included (Pato, 2026-12-29, MESITA-8126: "keep the bar always black"; they wore it in white for a day). Mesita at the left, the phone bar's items (`nav-items.ts`) centred in the band, plain words with no icons and no sub-rows, and at the right **Investors** (`/mesita#investors`, on every page; Pato, 2026-12-30, MESITA-8152) and **EN / ES** (the visitor's language choice, kept a year in the `mesita_lang` cookie; it wins over the device's language). Writing to Mesita is **Get in Touch** on About Mesita, which opens the contact window: `openContact()` (`shell/contact.ts`) from any button, one window in the shell (`shell/ContactWindow.tsx`), the investors' form when an investor's button asks for it ([For Investors](investors.md#getting-in-touch)) and `shell/ContactDialog.tsx` (MESITA-7445) for every other: name (optional), email and message, sent through `consumer-contact-send` to Admin › Reports ([Reports](../admins/reports.md)), then "Message sent" with the address the answer goes to (`decision:` an email until a contact page exists):

- the wordmark, "mesita." alone, white with a pink dot as in the phone app (`brand/Wordmark.tsx`, MESITA-8127): a link to `/discover`;
- **Mesita Guide** (a compass), a link to `/discover`;
- **About Mesita** (the M), a link to `/mesita` ([the page](app-and-business.md));
- **Referrals** (a gift), hidden while Referrals is closed (`REFERRALS_OPEN`), a link to `/referrals` ([the page](app-and-business.md#referrals)).

The menu is **Mesita Guide · About Mesita** at every width (Pato, 2026-12-30, MESITA-8152; Apps · Discover · Add before). Add a place is opened from the Guide.

Items are 40px pills, 15px, white at 80%; a hover lays a faint white pill.

The page you are on is white and semibold on a faint white pill (`bg-white/15`) (`use-lit-tab.ts`, reading `routes.ts`); a place, its pages and Add light Mesita Guide. Terms and Privacy are on the photo pages, not in the menu.

**Referrals on Add** (hidden while Referrals is closed): one slim white pill at the top of Add's photo (`create/ReferralsCard.tsx`): a pink gift, "Know restaurants not on Mesita?", "Earn 50%" and, from `md`, a chevron (on a phone the words are 13px so the line fits). On a phone it sits at the photo's top under the Mesita header, the title and field at the foot; from `md` it is centred above the title. It links `/referrals`. The Guide asks too, "Don't see your place? Add it", which opens `/add`: the places column's last row from `md`, and a white pill above the carousel on a phone.

A page that fills the window (Discover, also behind a pasted place) takes the window's height less the top bar from `lg` (`WIDE_PAGE_H` in `components/guest/chrome.ts`, `lg:h-[calc(100dvh-4rem)]`) and the height less the bottom bar below it; the photo pages and Add are at least that tall.

## Below `lg`: the bottom bar

One column that copies the phone app. From `md` to `lg` the pages keep their tablet layouts inside it. Each page draws its own header. Every guest page but the place shares **the phone's Mesita header** (`PhoneMesitaHeader` in `BrandHeader.tsx`): a 56px `ink` band with the same wordmark (a link to `/discover`), centred on pages with no control in the header; on Discover the word sits at the left and, below `md`, the city button at its right, and on About Mesita **Investors**. The **bottom bar** (`BottomBar.tsx`, items in `nav-items.ts`) has two items of the same width (MESITA-8152): **Mesita Guide** (`/discover`, the compass) and **About Mesita** (`/mesita`, the M); **Referrals** (`/referrals`, a gift) joins after them while it is open; the bar is `ink` with 11px semibold `on-dark-muted` words (the page's root is `ink` too, so a bounce past the top or bottom shows the bar's colour, never white; the phone app's bar is white), the lit one a `pink-950` circle with a `pink-200` icon, a `pink-200` word and a short `pink-200` bar above it. The phone app's signed-out bar is its twin with **Sign** in App's place ([Routing](../mobile-app/routing.md)). It navigates on finger-down, not on click, so a tap feels instant. It hides wherever `routes.ts` says `bar: false`: on a place and its sub-pages (the place owns the whole screen); from `md`, where a place is a modal, the bar stays under its dim. It also steps aside while the keyboard is up (`use-keyboard-open.ts`): while a field that takes typing has focus, or while the visual viewport is more than 150px shorter than the window. Every text field is 16px on a phone, so iOS does not zoom the page on focus, and the page never zooms on a phone: the guest viewport says `maximum-scale=1, user-scalable=no`, `touch-action: manipulation` on the shell stops double-tap zoom, and `NoPageZoom.tsx` cancels iOS Safari's pinch anywhere outside `[data-map-zoom]` (the Discover map, which still pinches); under 400px the place cards' Reserve and Discounts drop their icons so both words fit.

## Dark bands

The phone's Mesita header and the bottom bar are the system's `ink`, as the wide top bar is, in the WebNav's colours (MESITA-7625; dark plum `#191116` since MESITA-7442, wine before): `on-dark-muted` words, the lit item `pink-200` on `pink-950`, each set by its own classes beside `.guest-web`. The browser's `theme-color` is the same `ink` (`GUEST_THEME_COLOR` in `chrome.ts`), so an installed app's title bar is one with the bar, never wine (Pato, MESITA-7155). `.guest-web` (in `src/app/globals.css`) sets ink on its own element and wins over a utility there, so each menu item and the header's Mesita link name their colour themselves.

## The modals' look

Every modal of the frame but the place modal shares one look: `home/LocalDialog` is a white sheet with 24px corners, up to 460px across (760px for the wide Add checkout), over a darker blurred backdrop (`rgba(23,23,23,0.55)`, 6px blur). With `sheet` it is a bottom sheet on a phone: the window that waits for a place being added. Its parts live in `components/guest/modal/parts.tsx`: a round close top right (white on a dark top), the grey icon tile, the head (tile, optional tag, a 24px extrabold title, one grey line), the main action (52px, black, or black where the action only closes), the grey second action, black **store pills** (App Store, Google Play, with the Apple and Android marks), the **QR row** (the QR to `mesita.ai/consumer-app` and "On a computer? Scan this with your phone.", from `md` only) and numbered steps on grey discs. Escape or a click outside closes any of them. No modal wears wine: actions, dark tops, chosen tabs and cards and checks are black `#171717`, tiles grey `#f2f2f0`; green says done and red says failed.

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`. There is no Get the app modal: getting the app is `/consumer-app`, which goes to the phone's store or to Mesita Wallet on About Mesita, and a link that asks for the app (Memo's limit line) opens it.

| Kind | Opened by | What it shows |
| --- | --- | --- |
| `reserve` | Reserve on a card, a Search row or a place | A dark plum top with the place's name and a pink calendar tile; "Reserve at {place} in the app", its line, the app's **Reservations** (`guest.apps.listing.*`), the store pills, the QR row |
| `like` | A place's Like | The same with a heart, "Like {place} in the app", "Your likes live in the Mesita app, with the places you want to try next." and **Discovery** |

**Buy Credits has no modal** (Pato, 2026-12-29, MESITA-8148). Add to Wallet on a card, and Buy Bonus and Credits on a place, leave mesita.ai for that place's vouchers in the customer app, `https://app.mesita.ai/wallet/place/<id>/buy` (`lib/app-site.ts`). The app keeps the address through sign-in ([Mesita on the web](../mobile-app/web.md)), so the customer signs in first and then buys. mesita.ai itself still signs no one in and sells nothing.

Until a store address is set, a store pill links nothing (`aria-disabled`, no arrow) and never says Soon. The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

## The place modal

**The page behind an open window never scrolls** (Pato, 2026-12-29, MESITA-8139: "i don't like that you can scroll over the modals"). Every window carries `aria-modal` while it is open, and one rule in `globals.css` holds the document still for all of them; a new window gets it by saying `aria-modal`. The window's own content scrolls.

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a plain white modal centred over a light dim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. It appears and closes at once, with no slide, scale or fade, and the page under it (Discover's map) stays sharp, never blurred, and does not move. The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell and its bottom bar.

## Add a place

Every Add opens the `/add` page (Pato, 2026-12-16, MESITA-7174): the pill and the last row of the Guide's places, its empty-area card (`search/AddPlaceButton.tsx`) (`search/SearchListPanel.tsx` holds the row, `search/search-catalog-overlays.tsx` the pill). `components/guest/add/PlaceWait.tsx`, mounted once in the shell, waits for the place on any guest page, in a window or, once closed, a bar at the foot. The flow is [Add a place on the web](add-a-place.md).

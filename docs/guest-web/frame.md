# The frame: menus, bands and modals

Every guest page sits in one frame, `components/guest/GuestShell.tsx`, drawn by `src/app/(guest)/layout.tsx`. On a wide window (`lg`, 1024px up) the frame is a top bar and the page under it; on anything narrower, a tablet included, it is the page alone, whose header holds the same menu (MESITA-8156; a bottom bar before). The pages' own layouts and the place modal change at `md` (768px). The frame also mounts the modals any page can open: Contact, Reserve, Discounts, Like, and the one that waits for a place just paid for. Narrow or wide is decided by CSS breakpoints alone, never by a script, so the server's first paint already has the right frame.

## From `lg`: the top bar

`components/guest/shell/TopBar.tsx` is the design system's WebNav (MESITA-7625): an `ink` `#1a0708` 64px band across the window's top (the system's is 60px; every wide page's height is the window less 4rem), sticky, with 15px semibold white words, the lit one in a pill (Pato, 2026-12-18, MESITA-7442: "try kind dark", "I like D", replacing MESITA-7441's white; earlier: Pato, 2026-12-18, MESITA-7434: "move sidebar menu to the top … sidebar looks no professional", replacing MESITA-7100's side bar; white, MESITA-7441: "that gray and menu look like a 2010s page", replacing MESITA-7435's wine). There is no side menu. It is the same black bar, with the same items (Pato, 2026-12-29, MESITA-8135: "use same header always"), on every guest route, the Mesita page and its theses included (Pato, 2026-12-29, MESITA-8126: "keep the bar always black"; they wore it in white for a day). Mesita at the left, the menu (`nav-items.ts`) centred in the band, plain words with no icons and no sub-rows, and at the right the other language (the visitor's choice, kept a year in the `mesita_lang` cookie; it wins over the device's language) and **Contact**. **Contact**, there and on Products and About, opens the contact window: `openContact()` (`shell/contact.ts`) from any button, one window in the shell (`shell/ContactWindow.tsx`), the investors' form when an investor's button asks for it ([For Investors](investors.md#getting-in-touch)) and `shell/ContactDialog.tsx` (MESITA-7445) for every other: name (optional), email and message, sent through `consumer-contact-send` to Admin › Reports ([Reports](../admins/reports.md)), then "Message sent" with the address the answer goes to (`decision:` an email until a contact page exists):

- the wordmark, "mesita." alone, white with a pink dot as in the phone app (`brand/Wordmark.tsx`, MESITA-8127): a link to `/discover`;
- **Mesita Guide**, a link to `/discover`;
- **Add a Place**, a link to `/add` ([the page](add-a-place.md));
- **Mesita Products**, a link to `/products` ([the page](app-and-business.md#products));
- **About Mesita**, a link to `/mesita` ([the page](app-and-business.md#mesita));
- **Referrals**, hidden while Referrals is closed (`REFERRALS_OPEN`), a link to `/referrals` ([the page](app-and-business.md#referrals)).

The menu is **Mesita Guide · Add a Place · Mesita Products · About Mesita** (Pato, 2026-12-30, MESITA-8168: "Guide, Add, Products, About", "return to add"; MESITA-8164: "aunque sean dos palabras por cada uno"); in Spanish Mesita Guide · Agrega un lugar · Productos de Mesita · Sobre Mesita. From `lg` to `xl` the four names sit in the bar's flow, between the wordmark and the buttons, so nothing touches at 1024px in either language; from `xl` they are centred in the band.

The language shows by its own name, and a tap changes to it. Contact (Contacto) is the header's one pink pill (Pato, 2026-12-30, MESITA-8164: "añádele color", "palabras más estándares"; Get in Touch before).

Every word is white and the page you are on stands in a lighter pill (`use-lit-tab.ts`, reading `routes.ts`); a place and its pages light Guide, `/add` its own item. Terms and Privacy are at the foot of Products and About, not in the menu.

**Referrals on Add** (hidden while Referrals is closed): one slim white pill at the top of Add's photo (`create/ReferralsCard.tsx`): a pink gift, "Know restaurants not on Mesita?", "Earn 50%" and, from `md`, a chevron (on a phone the words are 13px so the line fits). On a phone it sits at the photo's top under the Mesita header, the title and field at the foot; from `md` it is centred above the title. It links `/referrals`. The Guide's list ends on its own pink row, **Add a place to Mesita Guide**, which opens `/add`.

A page that fills the window (Discover, also behind a pasted place) takes the window's height less the top bar from `lg` (`WIDE_PAGE_H` in `components/guest/chrome.ts`, `lg:h-[calc(100dvh-4rem)]`) and the whole window below it; the photo pages and Add are at least that tall.

## Below `lg`: the header with the menu

One column. From `md` to `lg` the pages keep their tablet layouts inside it. Every guest page but the place draws **the phone's Mesita header** (`PhoneMesitaHeader` in `BrandHeader.tsx`): a sticky 56px `ink` band with the wordmark at the left (a link to `/discover`), and only the menu button at the right, open or closed. The button opens the menu over the whole screen (a native `<dialog>`): the four names, 30px, the lit one pink, then a smaller second part, **Contact**, which opens the same contact window, and the other language (Pato, 2026-12-30, MESITA-8168: "ese Contact mándalo al menú secundario también"). There is no bottom bar (MESITA-8156).  A place and its sub-pages own the whole screen, with their own Back.

Every text field is 16px on a phone, so iOS does not zoom the page on focus, and the page never zooms on a phone: the guest viewport says `maximum-scale=1, user-scalable=no`, `touch-action: manipulation` on the shell stops double-tap zoom, and `NoPageZoom.tsx` cancels iOS Safari's pinch anywhere outside `[data-map-zoom]` (the Guide's map, which still pinches).

## Dark bands

The phone's Mesita header is the system's `ink`, as the wide top bar is (MESITA-7625): white words, each set by its own classes beside `.guest-web`. The browser's `theme-color` is the same `ink` (`GUEST_THEME_COLOR` in `chrome.ts`), so an installed app's title bar is one with the bar, never wine (Pato, MESITA-7155). `.guest-web` (in `src/app/globals.css`) sets ink on its own element and wins over a utility there, so each menu item and the header's Mesita link name their colour themselves.

## The modals' look

Every modal of the frame but the place modal shares one look: `home/LocalDialog` is a white sheet with 24px corners, up to 460px across (760px for the wide Add checkout), over a darker blurred backdrop (`rgba(23,23,23,0.55)`, 6px blur). With `sheet` it is a bottom sheet on a phone: the window that waits for a place being added. Its parts live in `components/guest/modal/parts.tsx`: a round close top right (white on a dark top), the grey icon tile, the head (tile, optional tag, a 24px extrabold title, one grey line), the main action (52px, black, or black where the action only closes), the grey second action, black **store pills** (App Store, Google Play, with the Apple and Android marks), the **QR row** (the QR to `mesita.ai/consumer-app` and "On a computer? Scan this with your phone.", from `md` only) and numbered steps on grey discs. Escape or a click outside closes any of them. No modal wears wine: actions, dark tops, chosen tabs and cards and checks are black `#171717`, tiles grey `#f2f2f0`; green says done and red says failed.

## The app modals

`components/guest/app/AppDialogs.tsx` is mounted once in the shell. A button anywhere calls `openAppDialog(kind, place?)` (`open-app-dialogs.ts`), which fires the window event `mesita:app-dialog`. There is no Get the app modal: getting the app is `/consumer-app`, which goes to the phone's store or to Mesita Wallet on Products, and a link that asks for the app (Memo's limit line) opens it.

| Kind | Opened by | What it shows |
| --- | --- | --- |
| `reserve` | Reserve on a place, or on Memo's card | A dark plum top with the place's name and a pink calendar tile; "Reserve at {place} in the app", its line, the app's **Reservations** (`guest.apps.listing.*`), the store pills, the QR row |
| `like` | A place's Like | The same with a heart, "Like {place} in the app", "Your likes live in the Mesita app, with the places you want to try next." and **Discovery** |

**Buy Credits has no modal** (Pato, 2026-12-29, MESITA-8148). Add to Wallet on a card, and Buy Bonus and Credits on a place, leave mesita.ai for that place's vouchers in the customer app, `https://app.mesita.ai/wallet/place/<id>/buy` (`lib/app-site.ts`). The app keeps the address through sign-in ([Mesita on the web](../mobile-app/web.md)), so the customer signs in first and then buys. mesita.ai itself still signs no one in and sells nothing.

Until a store address is set, a store pill links nothing (`aria-disabled`, no arrow) and never says Soon. The web has no referral code of its own: Referrals live in the phone app ([Referrals](../referrals/README.md)).

## The place modal

**The page behind an open window never scrolls** (Pato, 2026-12-29, MESITA-8139: "i don't like that you can scroll over the modals"). Every window carries `aria-modal` while it is open, and one rule in `globals.css` holds the document still for all of them; a new window gets it by saying `aria-modal`. The window's own content scrolls.

A place opened from a card, or a pasted `/place/<slug>`, is from `md` a plain white modal centred over a light dim (`overlay/SlideOverShell.tsx`), up to 440px wide and 880px tall. It appears and closes at once, with no slide, scale or fade, and the page under it (Discover's map) stays sharp, never blurred, and does not move. The scrim, Escape or the place's Back closes it; closing goes back in history. Below `md` the place is a full screen of its own (`place/PlaceLayer.tsx`) with Back, over the shell.

## Add a place

Every Add opens the `/add` page (Pato, 2026-12-16, MESITA-7174): the menu's **Add a Place**, the last row of the Guide's list and its empty-area card (`search/SearchListPanel.tsx`). `components/guest/add/PlaceWait.tsx`, mounted once in the shell, waits for the place on any guest page, in a window or, once closed, a bar at the foot. The flow is [Add a place on the web](add-a-place.md).

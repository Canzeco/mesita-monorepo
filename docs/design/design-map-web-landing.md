# Design map: web-landing

How mesita.ai (`apps/web-landing`) looks. It is two looks in one app: the pink marketing landing, where the brand leads at full strength, and the browse-only guest web, which copies the phone app's greys and wears white bands (only `/business`'s phone header is wine). A server switch decides which one a visitor sees at `/`. What each guest page does is [Guest web](../guest-web/README.md); this page is the look. Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; package law is `apps/web-landing/CLAUDE.md`.

## Which look a visitor sees

The server-only switch `GUEST_WEB` (`src/lib/guest-web.ts`, read by `guestWebOn()`) decides. On, `/` is the guest web's Home in the guest frame, and every page in the `src/app/(guest)/` group answers. Off, `/` is the pink landing and every guest page answers 404. `/pricing`, `/terms` and `/privacy` answer either way. `/about` always redirects (308) to `/business` (`next.config.ts`). Vercel binds env vars to a deployment, so flipping the switch takes a redeploy.

## Type and shape

Inter for every word: the app loads no display face, and `.font-display` maps to Inter. Outfit 700 (`--font-wordmark`, loaded with `preload: false`) writes only the word "Mesita" in the guest web's phone header. The landing's `--radius` is 0.875rem (14px). The guest web redeclares a smaller scale inside `.guest-web`: an 8px base (lg 8, xl 12, 2xl 16, 3xl 20, panel 12).

## The landing: the brand at full strength

The one surface where pink leads. `--primary` is `--brand-pink-text` (pink 600), `--ring` is `--brand-pink`, `--secondary` is `--brand-pink-deep`, and the canvas carries a whisper of the brand hue (`--background` `oklch(0.985 0.012 10)`, `--foreground` `oklch(0.18 0.06 15)`, `--border` `oklch(0.9 0.02 10)`). `.bg-hero` is two pink radials over a pink-white wash; `.bg-pink-gradient` is the call to action and `shadow-elev` the lift. The landing defines no `.bg-brand` and no dark theme. Body-size pink text is `--brand-pink-text` ([the contrast rule](../brand/colour.md#mesita-pink)).

**Composition is flat.** `src/app/page.tsx` stacks one component per section, top to bottom: `Nav` (sticky, `bg-background/85` with `backdrop-blur-md`, `MesitaLogo` at `h-7`) · `Hero` · `Guests` · `Places` · `Modules` · `Offers` · `Pricing` · `Close` · `Footer`. Each section writes its own heading; there is no shared section header. The page caps at `max-w-6xl`.

**The kit:** `components/landing/*` (the sections, `solution-list.tsx`, `solutions.ts`, `words.ts`, `urls.ts`, `pricing-page.tsx` for `/pricing`, `legal.tsx` for `/terms` and `/privacy`) and `components/ui/` (`button`, `badge`).

## The guest web: the phone's greys

The guest web's tokens live in one scoped `.guest-web {}` block, value for value the phone app's `WEB_COLORS` (`apps/mobile/src/design-tokens.ts`): page `#f2f2f2`, paper `#fff`, fill `#efefef`, border `#dbdbdb`, ink and primary `#171717`, muted words `#5d5d5d`, destructive `#e31418`. The block also holds the place screen's tokens (`--paper`, `--fill`, `--bone`, the fact colours, Premier's gold, the on-media words), the soft fill, hairline and control border, and the shadows; inside it both gradients turn ink. Utilities beside it: `scrollbar-hide`, `scrollbar-thin-dark`, the `type-*` roles. When the phone app and the guest web differ, the phone wins.

`.guest-web` sits on the side menu, the bottom bar, the phone header, the place slot and each guest page's centre wrapper, never on the shell root, so a page drawn in the shell can keep the landing's pink tokens.

**The wine bands.** Every guest web band below `md`, the phone header and the bottom bar, is wine, `--brand-pink-800` `#940543`; the side menu from `md` is white. The bands wear `.guest-dark` beside (or inside) `.guest-web`: `bg-card` becomes wine, the words paper, muted words white at 85%, and `bg-primary` a white pill with wine words. A light control on a band (Home's location box) wraps itself in `.guest-web` again. The browser's `theme-color` on every guest page is the same wine (`GUEST_PINK` in `components/guest/chrome.ts`; a meta tag cannot read a CSS variable, so the value lives twice and changes together).

## The guest frame

`components/guest/GuestShell.tsx`. Phone or desktop is decided by CSS alone (`md` 768px), never by a script, so the server's first paint is already the right frame.

- **Below `md`, the phone's frame:**
  - A 56px wine header (`BrandHeader.tsx`): the word "Mesita" in Outfit 700, 30px, with its Beta tag, in paper, linking Home; the page's own control on the right. Home and App draw it; Search's map is the page.
  - The bottom bar (`BottomBar.tsx`), wine: Home · Search · App (`nav-items.ts`). The lit item is a white circle with a wine icon, a semibold white label and a 4px bar on top; the rest are muted. It navigates on finger-down. A place owns the whole screen and hides the bar.
  - A place opened from a card is a full screen of its own (`components/guest/place/PlaceLayer`).
- **From `md`, the wide side menu** (`shell/TopBar.tsx`): a 220px white column down the window's left with a `#ebebeb` hairline at its right, sticky and the window's height, on every guest route. On top, the ink mark (`/brand/mark-black.svg`) and "Mesita" in the body family, extrabold, linking Home (no Beta tag). Then 44px rows with 15px ink words, each with its 20px icon, in two groups split by a gap: Home, Search; then Business, Referrals, Add a place and Get the app (the last three open their modals). The lit row is a `#f2f2f2` fill with bold words; a hovered row is `#f7f7f7`. Pages that fill the window (Home, Search) are the window's full height from `md` (`WIDE_PAGE_H`).
- **An open place from `md`** is a white modal centred over a dark scrim (`overlay/SlideOverShell.tsx`); Home's grid or Search's map never moves under it. The scrim or Escape closes it, which runs Back.
- **The QR** to mesita.ai/app is ink on a white tile inside a hairline (`AppQr.tsx`).

## For business

`/business` is its own page for restaurants, cafés and bars (`components/guest/business/BusinessPage.tsx`), in white, grey and ink with wine accents, not the pink landing. Below `md` it draws its own sticky wine header (the mark, Mesita, Home, Search, Business, App); from `md` the shell's side menu is its menu.

## Where the code lives

`src/app/page.tsx` (the switch at `/`), `src/app/(guest)/layout.tsx` (the guest group), `components/guest/*` (the guest web: `GuestShell`, `BrandHeader`, `BottomBar`, `shell/TopBar`, `overlay/`, `place/`, `home/`, `search/`, `business/`, `add/`, `app/`), `components/landing/*`, `components/brand/*` (generated: `MesitaLogo`, `MesitaMark`, `MesitaBetaTag`).

# Design map: web-landing

How mesita.ai (`apps/web-landing`) looks. It holds two looks: the browse-only guest web, which copies the phone app's greys inside wine menus, and the pink landing kit, which draws only `/pricing`, `/terms` and `/privacy`. What each guest page does is [Guest web](../guest-web/README.md); this page is the look. Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; package law is `apps/web-landing/CLAUDE.md`.

## Which look a visitor sees

The server-only switch `GUEST_WEB` (`src/lib/guest-web.ts`, read by `guestWebOn()`) decides, in `src/proxy.ts`. On (production), `/` is Discover (the proxy rewrites it to `app/(guest)/search`, and `/search` and `/home/*` answer 308 to `/`), and every page in the `src/app/(guest)/` group answers. Off, `/` is a plain 404 and every old guest address answers the "Open Mesita" page. `src/app/page.tsx`, the pink landing, is reached by no request either way. `/pricing`, `/terms` and `/privacy` answer either way. `/about` redirects (308) to `/business`, `/create` to `/add` and `/referrals` to `/add?referrals` (`next.config.ts`). Vercel binds env vars to a deployment, so flipping the switch takes a redeploy.

## Type and shape

Inter for every word: the app loads no display face, and `.font-display` maps to Inter. Outfit 700 is loaded as `--font-wordmark` (`preload: false`), but no element uses it: the word "Mesita" in the menus is Inter extrabold. The landing kit's `--radius` is 0.875rem (14px). The guest web redeclares a smaller scale inside `.guest-web`: an 8px base (lg 8, xl 12, 2xl 16, 3xl 20, panel 12).

## The landing kit: the brand at full strength

The one surface where pink leads. `:root` sets `--primary` to `--brand-pink-text` (pink 600), `--ring` to `--brand-pink`, `--secondary` to `--brand-pink-deep`, and the canvas carries a whisper of the brand hue (`--background` `oklch(0.985 0.012 10)`, `--foreground` `oklch(0.18 0.06 15)`, `--border` `oklch(0.9 0.02 10)`). `.bg-hero` is two pink radials over a pink-white wash; `.bg-pink-gradient` is the call to action and `shadow-elev` the lift. There is no `.bg-brand` and no dark theme. Body-size pink text is `--brand-pink-text` ([the contrast rule](../brand/colour.md#mesita-pink)).

**The kit:** `components/landing/*` (`pricing-page.tsx` for `/pricing`, `legal.tsx` for `/terms` and `/privacy`, and the sections `page.tsx` still stacks: `Nav` · `Hero` · `Guests` · `Places` · `Modules` · `Offers` · `Pricing` · `Close` · `Footer`) and `components/ui/` (`button`, `badge`).

## The guest web: the phone's greys

The guest web's tokens live in one scoped `.guest-web {}` block, and since MESITA-7528 its colour roles read the design system (`--ds-*`), as the phone's do (MESITA-7505): page, paper, fill, `fill-strong` for the bone, `border` (also the control border), `separator` for the hairline, `ink` for the words, primary, ring and both gradients, `muted` words, `danger`, `scrim` for the media glass, `positive` for open and price, `star`, and Premier's gold and ink. Small details only (Pato, 2026-12-20): what still differs stays until his call: Reserve and Buy Credits in the guest web's own pink `#ff5c97` (MESITA-7444, 7455), the blue distance fact, the red closed fact, the soft fill, the on-media muted words, the radii and the shadows. The block also holds the place screen's tokens (`--paper`, `--fill`, `--bone`, the fact colours, Premier's gold, the on-media words), the soft fill, hairline and control border, and the shadows; inside it both gradients turn ink. Utilities beside it: `scrollbar-hide`, `scrollbar-thin-dark`, the `type-*` roles. When the phone app and the guest web differ, the phone wins, except the menus.

`.guest-web` sits on the top bar, the bottom bar, the phone header, the place slot (`RightColumn`) and each guest page's own wrapper, never on the shell root.

**The wine menus.** Every guest web menu is wine `#940543` (`--brand-pink-800`) with white words: the phone header and the bottom bar below `lg`, the top bar from `lg`. Each writes the colour as `bg-[#940543]` on itself; there is no shared class. The browser's `theme-color` on every guest page is white (`GUEST_THEME_COLOR` in `components/guest/chrome.ts`, MESITA-7155), and `html:has([data-guest-shell])` paints the page root wine so an overscroll bounce shows wine, never white. The phone app's bar stays white; on the web the menus are wine (Pato, 2026-12-14).

## The guest frame

`components/guest/GuestShell.tsx`. Narrow or wide is decided by CSS alone (the menu at `lg` 1024px, the pages' layouts at `md` 768px), never by a script, so the server's first paint is already the right frame. The items are the same everywhere (Referrals is hidden while it is closed) (`nav-items.ts`, labels in `i18n/locales/en.json`): **Discover** (`/`, a compass) · **Add** (`/add`, Add a place) · **Referrals** (`/referrals`, a gift) · **Consumers** (`/app`) · **Businesses** (`/business`).

- **From `lg`, the top bar** (`shell/TopBar.tsx`, MESITA-7434): a wine 64px band across the window's top, sticky (MESITA-7435). The white M (`/brand/mark-white.svg`) and "Mesita" in extrabold white link Discover at the left; the five items sit centred in the band as words, no icons: 40px pills, 15px, white at 80%, a hover lays a faint white pill. The lit item is white, semibold, on a faint white pill (`bg-white/15`). A page that fills the window (Discover) is the window's height less the bar (`WIDE_PAGE_H`).
- **Below `lg`, the phone's frame** (tablets too):
  - A 56px wine header (`PhoneMesitaHeader` in `BrandHeader.tsx`): the white M on a faint white tile and the word Mesita in white, linking Discover, centred, or at the left when the page puts its own control at the right (Discover's city button).
  - The bottom bar (`BottomBar.tsx`), wine, with the five items. The lit item is a white circle with a wine icon, a semibold white label and a 4px bar on top; the rest are white at 75%. It navigates on finger-down, and steps aside while the keyboard is up. A place owns the whole screen and hides the bar below `md` (`barShowsOn` in `routes.ts`).
  - A place is a full screen of its own (`place/PlaceLayer.tsx`).
- **An open place from `md`** is a white modal centred over a light dim, black at 30% (`overlay/SlideOverShell.tsx`); Discover's map never moves under it. The dim or Escape closes it, which runs Back.
- **The QR** to mesita.ai/consumer-app is ink on a white tile inside a hairline (`AppQr.tsx`).

## The app pages

`/app` and `/business` are the Consumers and Businesses pages (`components/guest/AppListing.tsx`), one layout read like an app store listing (Pato, 2026-12-14): on white, a photo with the slogan, the wine Mesita tile and the app's name, a hairline grid of what it does and black store buttons, under the shell's menus.

## Where the code lives

`src/proxy.ts` (the switch at `/`), `src/app/(guest)/layout.tsx` (the guest group), `components/guest/*` (the guest web: `GuestShell`, `BrandHeader`, `BottomBar`, `nav-items.ts`, `routes.ts`, `chrome.ts`, `shell/TopBar`, `overlay/`, `place/`, `search/`, `create/`, `add/`, `app/`), `components/landing/*`, `components/brand/*` (generated: `MesitaLogo`, `MesitaMark`, `MesitaBetaTag`).

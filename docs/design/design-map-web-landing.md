# Design map: web-landing

How mesita.ai (`apps/web-landing`) looks. It holds two looks: the browse-only guest web, which copies the phone app's greys inside dark menus, and the pink landing kit, which draws only `/pricing`, `/terms` and `/privacy`. What each guest page does is [Guest web](../guest-web/README.md); this page is the look. Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; package law is `apps/web-landing/CLAUDE.md`.

## Which look a visitor sees

The server-only switch `GUEST_WEB` (`src/lib/guest-web.ts`, read by `guestWebOn()`) decides, in `src/proxy.ts`. On (production), `/` is Discover (the proxy rewrites it to `app/(guest)/search`, and `/search` and `/home/*` answer 308 to `/`), and every page in the `src/app/(guest)/` group answers. Off, `/` is a plain 404 and every old guest address answers the "Open Mesita" page. `/pricing`, `/terms` and `/privacy` answer either way. `/about` redirects (308) to `/business`, `/create` to `/add` and `/referrals` to `/add?referrals` (`next.config.ts`). Vercel binds env vars to a deployment, so flipping the switch takes a redeploy.

## Type and shape

Inter for every word: the app loads no display face, and `.font-display` maps to Inter. Outfit 700 is loaded as `--font-wordmark` (`preload: false`), but no element uses it: the word "mesita." in the menus is the brand's drawing (`brand/Wordmark.tsx`). The landing kit's `--radius` is 0.875rem (14px). The guest web redeclares a smaller scale inside `.guest-web`, snapped to the design system's corners (MESITA-7625): sm and md 6, lg 8, xl 12, 2xl 16, 3xl 22, panel 12.

## The landing kit: the brand at full strength

The one surface where pink leads. `:root` sets `--primary` to `--brand-pink-text` (pink 600), `--ring` to `--brand-pink`, `--secondary` to `--brand-pink-deep`, and the canvas carries a whisper of the brand hue (`--background` `oklch(0.985 0.012 10)`, `--foreground` `oklch(0.18 0.06 15)`, `--border` `oklch(0.9 0.02 10)`). `.bg-hero` is two pink radials over a pink-white wash (Discover's map wears it while it loads). There is no `.bg-pink-gradient`, no `.bg-brand` and no dark theme. Body-size pink text is `--brand-pink-text` ([the contrast rule](../brand/colour.md#mesita-pink)).

**The kit:** `components/landing/*` (`pricing-page.tsx` for `/pricing`, `legal.tsx` for `/terms` and `/privacy`, and the `Nav` and `Footer` around both) and `components/ui/button`, which since MESITA-7625 is the design system's Button (a 50px capsule, 17px semibold, `primary` pink `tint` under dark words, 30px and 15px bold when small).

## The guest web: the phone's greys

The guest web's tokens live in one scoped `.guest-web {}` block, and since MESITA-7528 its colour roles read the design system (`--ds-*`), as the phone's do (MESITA-7505): page, paper, fill, `fill-strong` for the bone, `border` (also the control border), `separator` for the hairline, `ink` for the words, primary, ring and both gradients, `muted` words, `danger`, `scrim` for the media glass, `positive` for open and price, `star`, and Premier's gold and ink. Since MESITA-7625 the moves 7528 held back have landed too: Reserve is `tint` under dark words and Buy Credits the system's green (`buy-credits`), no longer the guest web's own pink `#ff5c97`; the closed fact is `danger` and the distance `muted` (blue means a bid); the soft fill is `fill`; the on-media muted words are `on-dark-muted`; every lift is `shadow-card` or `shadow-float` (the media shadow under words on a photo and the danger glow stay). The block also holds the place screen's tokens (`--paper`, `--fill`, `--bone`, the fact colours, Premier's gold, the on-media words), the soft fill, hairline and control border, and the shadows; inside it both gradients turn ink. Utilities beside it: `scrollbar-hide`, `scrollbar-thin-dark`, the `type-*` roles. When the phone app and the guest web differ, the phone wins, except the menus.

`.guest-web` sits on the top bar, the bottom bar, the phone header, the place slot (`RightColumn`) and each guest page's own wrapper, never on the shell root.

**The dark menus.** Every guest web menu is the design system's WebNav colours (MESITA-7625): an `ink` band with `on-dark-muted` words, the lit item `pink-200` on `pink-950`: the top bar from `lg`, the phone header and the bottom bar below it. Each writes its colours on itself with the `ds-` utilities; there is no shared class. The browser's `theme-color` on every guest page is the same `ink` (`GUEST_THEME_COLOR` in `components/guest/chrome.ts`), and `html:has([data-guest-shell])` paints the page root `ink` so an overscroll bounce shows the bar's colour, never white. The phone app's bar stays white; on the web the menus are dark (Pato, 2026-12-18, MESITA-7442: "I like D"; wine before).

## The pages draw with the system

Since MESITA-7629 every guest page and the landing kit write their own classes with the design system's values, never a hex or an off-scale step: colours as `ds-` utilities (`text-ds-ink`, `text-ds-muted`, `bg-ds-fill`, `border-ds-separator`, `bg-ds-tint` under `text-ds-ink`, the status pairs for the green, red and amber notes, `ds-premier-gold`), corners as `rounded-ds-*` (6, 8, 12, 16, 22 or the capsule), lifts as `shadow-ds-card` and `shadow-ds-float`, and spacing on the 4, 8, 12, 16, 20, 24, 32 steps. Font sizes are the system's type scale written as arbitrary sizes (`text-[15px]/5`, `text-[17px]/[22px]`, up to 56px), because this app's `cn` is a plain `tailwind-merge`, which would read `text-ds-subhead` as a colour and drop one of the two. For the same reason a component whose corners a caller can override (`AppQr`, `home/Skeleton`, the Discover list and rail cards) writes them as `rounded-(--ds-radius-*)`, which `tailwind-merge` resolves. Section rhythm above 32px (a page's `py-10` and up) is layout and stays. Still literal, on purpose: the share images and icons under `src/app/og/` and the app icons (an image renderer cannot read CSS variables), the investors chart's colours, the social face's three colours, the QR's ink (the system's `ink` value) and the gift card's gold bow.

## The guest frame

`components/guest/GuestShell.tsx`. Narrow or wide is decided by CSS alone (the menu at `lg` 1024px, the pages' layouts at `md` 768px), never by a script, so the server's first paint is already the right frame. The items are the same everywhere (Referrals is hidden while it is closed) (`nav-items.ts`, labels in `i18n/locales/en.json`): **Discover** (`/`, a compass) · **Add** (`/add`, Add a place) · **Referrals** (`/referrals`, a gift) · **Consumers** (`/app`) · **Businesses** (`/business`).

- **From `lg`, the top bar** (`shell/TopBar.tsx`, MESITA-7434), the system's WebNav: an `ink` 64px band across the window's top, sticky (MESITA-7435). The white M (`/brand/mark-white.svg`) and "Mesita" in extrabold white link Discover at the left; the items sit centred in the band as words, no icons: 40px capsules, 15px semibold `on-dark-muted`, white on hover. The lit item is a `pink-950` capsule with `pink-200` words. At the right, EN / ES in 13px semibold, and nothing else on any page (MESITA-8135). A page that fills the window (Discover) is the window's height less the bar (`WIDE_PAGE_H`).
- **Below `lg`, the phone's frame** (tablets too):
  - A 56px `ink` header (`PhoneMesitaHeader` in `BrandHeader.tsx`): the white M on a faint white tile and the word Mesita in white, linking Discover, centred, or at the left when the page puts its own control at the right (Discover's city button).
  - The bottom bar (`BottomBar.tsx`), `ink`, with the items in 11px semibold. The lit item is a `pink-950` circle with a `pink-200` icon, a `pink-200` label and a 4px `pink-200` bar on top; the rest are `on-dark-muted`. It navigates on finger-down, and steps aside while the keyboard is up. A place owns the whole screen and hides the bar below `md` (`barShowsOn` in `routes.ts`).
  - A place is a full screen of its own (`place/PlaceLayer.tsx`).
- **An open place from `md`** is a white modal centred over a light dim, black at 30% (`overlay/SlideOverShell.tsx`); Discover's map never moves under it. The dim or Escape closes it, which runs Back.
- **The QR** to mesita.ai/consumer-app is ink on a white tile inside a hairline (`AppQr.tsx`).

## The app pages

The Mesita page and the thesis are the site's light pages (MESITA-8114, MESITA-8123): white under the site's black bar, display titles in ink, one picture a section, phones drawn in CSS around real app screens. The measures they share are `components/guest/pitch/look.ts`; the designs are `designs/mesita-page/` for the Mesita page and `designs/three-pages/` for the thesis ([the pages](../guest-web/app-and-business.md), [For Investors](../guest-web/investors.md)).

## Where the code lives

`src/proxy.ts` (the switch at `/`), `src/app/(guest)/layout.tsx` (the guest group), `components/guest/*` (the guest web: `GuestShell`, `BrandHeader`, `BottomBar`, `nav-items.ts`, `routes.ts`, `chrome.ts`, `shell/TopBar`, `pitch/`, `consumers/`, `business/`, `investors/`, `overlay/`, `place/`, `search/`, `create/`, `add/`, `app/`), `components/landing/*`, `components/brand/*` (generated: `MesitaLogo`, `MesitaMark`, `MesitaBetaTag`).

# Design map: web-landing

How mesita.ai (`apps/web-landing`) looks. It holds two looks: the browse-only guest web, which copies the phone app's greys inside dark menus, and the white landing kit, which draws only `/pricing`, `/terms` and `/privacy`. What each guest page does is [Guest web](../guest-web/README.md); this page is the look. Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; package law is `apps/web-landing/CLAUDE.md`.

## Which look a visitor sees

The server-only switch `GUEST_WEB` (`src/lib/guest-web.ts`, read by `guestWebOn()`) decides, in `src/proxy.ts`. On (production), `/` is Discover (the proxy rewrites it to `app/(guest)/search`, and `/search` and `/home/*` answer 308 to `/`), and every page in the `src/app/(guest)/` group answers. Off, `/` is a plain 404 and every old guest address answers the "Open Mesita" page. `/pricing`, `/terms` and `/privacy` answer either way. `/about` redirects (308) to `/business` and `/create` to `/add` (`next.config.ts`). Vercel binds env vars to a deployment, so flipping the switch takes a redeploy.

## Type and shape

Inter for every word, and `.font-display` maps to Inter. Outfit 700 is loaded as `--font-wordmark` because the brand file asks for it (`preload: false`), but no element uses it: the word "mesita." in the menus is the brand's drawing (`brand/Wordmark.tsx`). The corners are the design system's, one scale for the whole app: Tailwind's `rounded-lg` is 8, `xl` 12, `2xl` 16, `3xl` 22.

## The theme holds no value of its own

**The guard.** `pnpm check-ds` (`scripts/check-ds.mjs`, part of `pnpm lint`, so a required check; MESITA-8267) reads every string under `src/` and the hand-written part of `globals.css`, and refuses a colour, text size, line height, weight, letter spacing, corner, shadow or spacing step the design system does not have. Its `ALLOWED` list names the exceptions and why: generated files, national flags, and the corners and shadows of the drawn phone and laptop. A missing value goes into `assets/design-system/build.py`, never into the list. It does not check which button a screen uses.

Every role in `globals.css` outside the two generated blocks names a token of [the design system](design-system.md) (MESITA-8258): `:root` is white `paper` with `ink` words, `tint-text` links and `separator` lines, which is what `/pricing`, `/terms` and `/privacy` wear; `.guest-web` puts the phone's grey `page` under the cards, `ink` where the site has its pink words, and `border` round its boxes. Nothing else differs between the two. A class names a token (`text-ds-ink`, `rounded-ds-md`, `shadow-ds-card`) or one of these roles, never a hex.

**What cannot read a CSS variable reads TypeScript.** `pnpm sync-ds` writes `src/generated/design-system.ts` from `assets/design-system/tokens.json`, and `pnpm lint` fails when it is stale. It feeds the Google map's styles and pins (`lib/map-defaults.ts`), the share images under `src/app/og/`, the browser's `theme-color`, the QR, the page that returns to an app, and `cn`, which learns the `ds-` names so `text-ds-subhead` beside `text-ds-ink` keeps both. Still literal, on purpose: the app icons, which `deno task sync-brand` generates.

**The kit:** `components/landing/*` (`pricing-page.tsx` for `/pricing`, `legal.tsx` for `/terms` and `/privacy`, and the `Nav` and `Footer` around both) and `components/ui/button`, the design system's Button (a 50px capsule, 17px semibold, `primary` pink `tint` under dark words, 30px and 15px bold when small).

`.guest-web` sits on the top bar, the phone header, the place slot (`RightColumn`) and each guest page's own wrapper, never on the shell root. When the phone app and the guest web differ, the phone wins, except the menus. With no map (no key), the map's box stays its own green (`map-park`), as it is while the tiles load.

**The dark menus.** Every guest web menu is the design system's WebNav colours (MESITA-7625): an `ink` band with `on-dark-muted` words, the lit item `pink-200` in a `pink-950` capsule: the top bar from `lg`, the phone header below it. Each writes its colours on itself with the `ds-` utilities; there is no shared class. The browser's `theme-color` on every guest page is the same `ink` (`GUEST_THEME_COLOR` in `components/guest/chrome.ts`), and `html:has([data-guest-shell])` paints the page root `ink` so an overscroll bounce shows the bar's colour, never white. The phone app's bar stays white; on the web the menus are dark (Pato, 2026-12-18, MESITA-7442: "I like D"; wine before).

## The pages draw with the system

Since MESITA-7629 every guest page and the landing kit write their own classes with the design system's values, never a hex or an off-scale step: colours as `ds-` utilities (`text-ds-ink`, `text-ds-muted`, `bg-ds-fill`, `border-ds-separator`, `bg-ds-tint` under `text-ds-ink`, the status pairs for the green, red and amber notes, `ds-premier-gold`), corners as `rounded-ds-*` (6, 8, 12, 16, 22 or the capsule), lifts as `shadow-ds-card` and `shadow-ds-float`, and spacing on the 4, 8, 12, 16, 20, 24, 32 steps. Section rhythm above 32px (a page's `py-10` and up) is layout and stays. 

## The guest frame

`components/guest/GuestShell.tsx`. Narrow or wide is decided by CSS alone (the menu at `lg` 1024px, the pages' layouts at `md` 768px), never by a script, so the server's first paint is already the right frame. The items are the same everywhere (`nav-items.ts`, labels in `i18n/locales/en.json`): **Discover** (`/`, a compass) · **Add** (`/add`, Add a place) · **Consumers** (`/app`) · **Businesses** (`/business`).

- **From `lg`, the top bar** (`shell/TopBar.tsx`, MESITA-7434), the system's WebNav: an `ink` 64px band across the window's top, sticky (MESITA-7435). The white M (`/brand/mark-white.svg`) and "Mesita" in extrabold white link Discover at the left; the items sit centred in the band as words, no icons: 40px capsules, 15px semibold `on-dark-muted`, white on hover. The lit item is a `pink-950` capsule with `pink-200` words. At the right, EN / ES in 13px semibold, and nothing else on any page (MESITA-8135). A page that fills the window (Discover) is the window's height less the bar (`WIDE_PAGE_H`).
- **Below `lg`, the phone's frame** (tablets too):
  - A 56px `ink` header (`PhoneMesitaHeader` in `BrandHeader.tsx`): the wordmark at the left, linking the Guide, and the menu's words at the right. No bottom bar.
  - A place is a full screen of its own (`place/PlaceLayer.tsx`).
- **An open place from `md`** is a white modal centred over a light dim, black at 30% (`overlay/SlideOverShell.tsx`); Discover's map never moves under it. From `lg` it is up to 1080px wide, the place in two columns: who it is and its buttons on white at the left, the tabs over their boxes on grey at the right (MESITA-8176). The dim or Escape closes it, which runs Back.
- **The QR** to mesita.ai/consumer-app is ink on a white tile inside a hairline (`AppQr.tsx`).

## The app pages

The Mesita page and the thesis are the site's light pages (MESITA-8114, MESITA-8123): white under the site's black bar, display titles in ink, one picture a section, phones drawn in CSS around real app screens. The measures they share are `components/guest/pitch/look.ts`; the designs are `designs/mesita-page/` for the Mesita page and `designs/three-pages/` for the thesis ([the pages](../guest-web/app-and-business.md), [For Investors](../guest-web/investors.md)).

## Where the code lives

`src/proxy.ts` (the switch at `/`), `src/app/(guest)/layout.tsx` (the guest group), `components/guest/*` (the guest web: `GuestShell`, `BrandHeader`, `nav-items.ts`, `routes.ts`, `chrome.ts`, `shell/TopBar`, `pitch/`, `consumers/`, `business/`, `investors/`, `overlay/`, `place/`, `search/`, `create/`, `add/`, `app/`), `components/landing/*`, `components/brand/*` (generated: `MesitaLogo`, `MesitaMark`, `MesitaBetaTag`).

# The brand system (§B)

How the brand is stored, generated and used in code: one source file, one script, generated outputs in every app, and a guidelines page that draws itself from them. Code comments cite the brand as "Design §B"; that is this folder, starting here.

## One source, one script

`assets/brand/brand.json` is hand-edited and validated against `assets/brand/brand.schema.json`, which requires every key the script reads, so a missing key stops the run and names its path. Its sections: `color` (the pink ramp, its roles, the action and status colours, the gradients), `type` (families, scale, weights), `art` (the mark, the wordmark, the lockups, the Beta tag, clear space, minimum sizes), `targets` (which apps it writes), `appIcons` and `phoneIcons`.

`deno task sync-brand` runs `scripts/sync-brand.ts` from the repo root and writes:

- `assets/brand/svg/*.svg`: every logo asset in four fills (no suffix is `currentColor`, then `-color`, `-black`, `-white`), plus `mark-badge.svg` and the phone icons' sources (`phone-icon-consumer`, `phone-icon-business`, `phone-android-foreground`).
- `assets/brand/tokens.css`: the whole token layer, the readable original.
- Each web app's `src/app/globals.css`, only between `BRAND-TOKENS:START` and `BRAND-TOKENS:END`. Everything outside the markers is the app's own.
- Each web app's `src/components/brand/*`: the logo components, the Beta tag and `brand-data.ts`.
- A web app's `public/brand/*.svg`: copies of the logos its own code loads by address, for OG images and `<img>` tags. `brand.json` `targets.files` names them; only web-landing has any (`mark-black`, `mark-white`, `wordmark-white`), and the script deletes a file an app is no longer given.
- Each web app's icons: `src/app/icon.svg`, `src/app/apple-icon.tsx` and `src/app/favicon.ico/route.tsx`.
- The phone's `apps/mobile/shared/src/generated/brand.ts`.

`deno task sync-brand:check` writes nothing and exits 1 on any drift; the `brand.yml` workflow runs it. `node scripts/render-brand-raster.mjs` rebuilds the PNG and PDF copies under `assets/brand/png` and `assets/brand/pdf` and the phone apps' icons and splash (it needs a local Chrome), and `deno task sync-brand:raster:check` checks them. `deno task test:brand` runs the script's tests. A merge conflict on a generated file is solved by regenerating, never by hand.

## The guidelines page

[admin.mesita.ai/brand](https://admin.mesita.ai/brand) (`apps/web-admin/src/app/(app)/brand/`: `page.tsx` lays out the sections, drawn from the `Brand*Sections.tsx` files beside it, `brand-parts.tsx` and `brand-values.ts`; unlisted, read-only) is the brand's visual guide. Its sections are Lockups, Mark and wordmark, Beta tag, Mesita Pink, Action colours, Status colours, Gradients, Typography, Type scale, Rules, Logo misuse and Voice. It reads only generated values: its status boxes are the kit's `StatusChip` over the ticket catalog, its amounts come from `moneyLabel`, its English words from `assets/i18n/glossary.json`. Change the brand and the page follows by itself.

## The mark is the table

The mark is the table-shaped M in `brand.json` `art` (Pato, 2026-12-16, MESITA-7146). It is in the generated assets, the favicons, every web and phone app icon, and the phone's Home tab. The products mostly write the word "Mesita" as type ([type](type-and-voice.md)) instead of drawing a lockup. The drawn lockup appears on the landing kit's nav and footer and the Admin sign-in; the guest web's menus draw the white mark from `public/brand/mark-white.svg` beside the word.

## The logo assets

- `mark`: the M alone, for icons, favicons and avatars. Its ink fills x 8–92, y 16.25–83.75 of a 100 viewBox.
- `wordmark`: "mesita." alone, outlines traced from Red Hat Display ExtraBold, which no product loads. Rare.
- `logo-horizontal`: the default. The mark at full height, the wordmark's baseline on its bottom, a gap of 0.26 times the mark's width.
- `logo-stacked`: splash, sign-in and share cards.
- `wordmark-beta`, `logo-horizontal-beta` and `beta-tag`: the tagged versions ([the Beta tag](beta-tag.md)).
- `mark-badge`: one baked file, the white mark on a pink rounded square, for tiles and OG images. It is not copied into any app.

**Clear space** is 0.35 times the mark's width on every side. **Minimums:** horizontal 56px wide (80px or more is comfortable), stacked 64px, bare mark 16px. Below about 80px prefer the bare mark.

**Misuse, never:** a live-text wordmark (it is outlines on purpose), mark and wordmark in different colours, a pink logo on pink (use `-white`), rotating, skewing, shadowing, outlining or squashing it, a circle crop (the badge is a rounded square), an emoji as the logo. `/brand` draws six of these with the shipped components so they are recognisable on sight.

## The app icons

`brand.json` `appIcons` gives each web app one tile colour, all in the Mesita pink family and each its menu's colour, with the white M on top: Mesita Guest (web-landing) wine `#940543`, Mesita Business plum `#47071f`, Admin ink `#141414`, Mesita Service (web-service) hot pink `#e10069`, Mesita Go (web-go) a deep pink `#bb0056`. The tiles let tabs, home screens and the Vercel dashboard tell the apps apart. An app already installed from Chrome can keep its old icon until Chrome refreshes it or it is installed again.

`phoneIcons` does the same for the three phone apps, with the same white mark (Pato, 2026-12-16, MESITA-7146: the table mark on all, never the old flame): Mesita pink `#fb2b7b`, Mesita Wallet ink `#1a0708`, Mesita Business wine `#940543`. `scripts/render-brand-raster.mjs` draws each app's `assets/icon.png`, the Android foreground (the white mark, also the themed icon) and the splash (the pink mark on white) in `apps/mobile/shared/assets/`; `apps/mobile/shared/app-config.js` names them and repeats the three colours as Android's background. They are native files: a change reaches a phone only with a new build of the app, never with an update.

## In code

Each web app's `src/components/brand/` holds:

- `MesitaLogo`: `variant="horizontal" | "stacked"`. Size it by height (`className="h-7 w-auto"`), colour it by text colour; pass `title={null}` when text beside it already says Mesita.
- `MesitaMark`: the M; it accepts and ignores `strokeWidth`, so it sits in a row of lucide icons.
- `MesitaWordmark`, `MesitaBetaTag`, and `brand-data.ts` (the brand as data: `BRAND_PINK_RAMP`, `BRAND_ACTIONS`, `BRAND_STATUSES`, `BRAND_TYPE`, `BRAND_BETA_TAG` and the rest, for pages that display the brand).

An app gets only the components `brand.json` `targets.components` gives it; an app not named there gets every one. web-admin gets every one; web-landing and web-go are given `MesitaLogo`, web-business `MesitaMark` and `MesitaBetaTag`, and web-service none, each only what its own code imports. The script deletes a component an app is no longer given, and `--check` counts one left behind as drift.

The phone reads `apps/mobile/shared/src/generated/brand.ts` and passes its values through `apps/mobile/shared/src/theme.ts`. Its own design system is [Mobile app › Design system](../mobile-app/design-system.md).

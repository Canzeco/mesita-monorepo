# The Beta tag

Mesita is a beta and says so with one small tag: the word "Beta" in a thin pill outline, to the right of the wordmark, centred on its x-height, word and pill in the wordmark's own colour. Its one source is `art.betaTag` in `assets/brand/brand.json`; `deno task sync-brand` checks it and generates every file that draws it.

## The rules

- Always the word Beta: never capitals, never another word.
- Never a fill, never an action or status colour: it takes the wordmark's colour.
- Never alone and never on an app icon. Once per screen.
- Only the wordmark and the horizontal lockup take it. The stacked lockup and the bare mark do not.
- It is part of the lockup: the logo's clear space is measured from the pill's outer edge, and nothing sits between the wordmark and the tag.

## Its measurements

The tag is type, not outlines: the body family (Inter), semibold, tracking 0.02em, never under the `meta` step (10px). Its size is half the drawn wordmark's x-height, which is 0.28 of the word's size when "Mesita" is set as type. In units of the tag's own type size: the pill is 1.6 high with 0.6 side padding and a 0.12 line, fully rounded, and the gap to the wordmark is 1.

## What the script holds and writes

`sync-brand` refuses a tag that is not the word Beta, a family or weight some product does not load, a floor that is not a scale step, a pill taller than the wordmark, and a stated minimum width that is not the measured one. It writes:

- `svg/beta-tag`, `svg/wordmark-beta` (minimum 170px wide) and `svg/logo-horizontal-beta` (minimum 231px wide), in the four fills, with public copies in every web app;
- `MesitaBetaTag.tsx` and `BRAND_BETA_TAG` (in `brand-data.ts`) for every web app given them;
- `BRAND_BETA_TAG` in `apps/mobile/src/generated/brand.ts`.

At those minimum widths the tag reaches its 10px floor. Below them, and at the wordmark's own minimum size, use the component, which holds the tag at 10px while the wordmark keeps shrinking. In the SVG files the word is live Inter with its width pinned by `textLength`, so a file loaded as an image on a machine without Inter draws a fallback face inside the same pill; on a screen, prefer the component. No PNG or PDF of the tagged lockups exists.

## Where it shows

- **The phone app**, beside every "Mesita" it writes: Home's header (`features/discovery/components/home-header.tsx`), the side menu (`components/side-menu.tsx`) and `CoverWordmark` on the sign-in cover and welcome card (`components/photo-cover.tsx`). All three use `components/beta-tag.tsx`, hand-written, which reads every length, the family, weight, tracking and word from the generated `BRAND_BETA_TAG` (passed through `theme.ts` as `betaTag`) and takes the wordmark's size and colour. In Home's header the word and tag never shrink, so the location pill beside them gives way and a long place name truncates. A screen reader hears one element, "Mesita Beta".
- **Mesita Business:** its sign-in page (`components/auth/Landing.tsx`) after the word "Mesita", and its side menu inside the wordmark (`components/shell/BusinessShell.tsx`), where the link's title is "Mesita Beta". In both, the tag sits inside the word's own span and takes its size and colour.
- **Admin:** the sign-in page (`src/app/page.tsx`) beside the pink `MesitaLogo`, and `/brand`, beside the written word at its own size and at the floor.
- **The guest web** on mesita.ai: the phone header below `md` (`components/guest/BrandHeader.tsx`), after the word, where a screen reader hears "Mesita Beta".

Nowhere else. The guest web's wide side menu (from `md`), the landing's own sections and the staff page (web-service) draw no tag.

# The theme law

The rules every screen of every app obeys about its look: the brand is generated, there is one brand with three looks, every app is light, and colour only appears where it means something. A look change that breaks one of these needs Pato.

## The brand is generated

`assets/brand/brand.json` is the truth for the logo, the colours and the type. `deno task sync-brand` writes every output from it ([the brand system](system.md)). Never hand-edit a generated brand file: the `brand.yml` workflow runs `deno task sync-brand:check` and fails on drift. A brand change is an edit to `brand.json` followed by `deno task sync-brand`, in one PR.

## One brand, three looks

- **The pink look** belongs to Admin and the landing kit. Admin (web-admin) sets `--primary` and `--ring` to the system's `tint` (the brand pink) on the system's `page` grey, with `ink` words, `muted`, `fill`, `border` and `danger` (MESITA-7530; a warm near-white `oklch(0.978 0.005 15)` before). Its member phone frame wears the same tokens. The landing kit on mesita.ai (`/pricing`, `/terms`, `/privacy`) sets `--primary` to `--brand-pink-text` (pink 600) and `--ring` to `--brand-pink`, on a ground with a whisper of the brand hue. In a console pink is an accent, never a canvas.
- **Mesita Business (web-business) wears the design system** (MESITA-7529): the `page` grey ground, `ink` words, and `ink` for the main button, an ON switch and each page's header band; `--ring` is `tint`. The role names stay (`--wine`, `--action-business`), each reading a `--ds-*` token; the wine `#940543` and the warm paper `#f7f3f1` (Pato, 2026-12-11) are gone on Pato's "the wine way?" (2026-12-20).
- **The achromatic look** belongs to the guest. The phone app is ink on white and grey (`apps/mobile/shared/src/theme.ts`, on the design system's tokens), and the guest web on mesita.ai copies it inside web-landing's `.guest-web` scope. Colour appears only where it means something: an [action colour](colour.md#action-colours), a status, danger.

Never carry one look into another without Pato.

## Every app is light, and only light

No app declares a dark theme. Pages use semantic tokens (`bg-background`, `bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`), never raw palette classes like `bg-zinc-900` or `border-white/10`. White words go only on a dark fill or a photo. Modal scrims stay dark (`bg-black/30` to `/60`).

The menus are the one exception: each app's menu is a dark band with white words.

| App | Menu | Colour |
| --- | --- | --- |
| Admin | The rail (`components/Sidebar.tsx`) | `bg-foreground`, the console's near-black ink |
| Mesita Business | The side menu, `.business-rail` in `globals.css` | ink `#141414` |
| Guest web | The top bar from `lg` (`shell/TopBar.tsx`); the phone header and the bottom bar below it | wine `#940543`, written `bg-[#940543]` |
| Phone app | Home's header band and the side menu | ink (`colors.ink`) |
| Phone app, Business side | Every page's header band | wine `#940543` (`businessColors.wine`) |

## How each app should feel

- **The guest app reads premium:** photo first, one clear lead per screen, real hierarchy. A stack of identical cards is a regression.
- **The consoles read calm and dense:** many rows on a screen, colour only as accent.
- **The landing kit reads as a pitch:** generous, pink-led sections (`/pricing` today).

## Seeing and undoing a change

There are no preview deployments: a look change is seen on production after its merge, and a bad one is undone by a revert PR. The steps are in [Operations › Rollback](../operations/rollback.md).

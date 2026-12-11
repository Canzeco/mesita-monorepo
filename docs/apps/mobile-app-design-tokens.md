# 9.1 Design tokens

The values in `src/theme.ts`. The rules for using them are [9. Design system](mobile-app-design-system.md). Colours and radii come from `src/design-tokens.ts` (hand-owned, the web hosts' values); type and shadows are in `theme.ts`; the brand's pink and type scale come from `src/generated/brand.ts`.

| Token | Value |
| --- | --- |
| `page`, `paper`, `fill` | #f2f2f2, #ffffff, #efefef |
| `ink`, `muted`, `border` | #171717, #5d5d5d, #dbdbdb (each the hex of the web's oklch token) |
| `reserve`, `danger` | #da3743, the web's `--destructive` |
| `prepay`, `payBill`, `bid` | Buy Credits green #00d66f (ink words), Pay Bill black #0a0a0a, Bid Credits blue #2563eb on `bidSoft` #eff6ff |
| `meHero` | #141414, Me's ink card |
| Type (size / line, weight) | `text` holds the web's text classes in use, size/line in points: Tailwind's `xs` 12/16 · `sm` 14/20 · `base` 16/24 · `lg` 18/28 · `xl` 20/28 · `2xl` 24/32 · `3xl` 30/36 · `4xl` 36/40 · `5xl` 48/48, and globals.css's `meta` 10/14 · `label` 11/15.4 · `body` 13/19.5 · `eyebrow` 12/15.6 semibold, 0.14em, uppercase. `weight` is three: 400, 600, 700 (no medium; Inter 400, 600 and 700 are bundled). `tracking.tight` is -0.025em. The roles in `type` (`title`, `heading`, `body`, `label`, `small`, `caption`, …) are each one `text` step plus a weight. Android's font padding is off in `Text`. |
| Spacing | `space`: 4 · 8 · 12 · 16 · 24 · 32 |
| Radii | The web hosts': `base` 4 · `sm` 10 · `md` 12 · `lg` 14 · `xl` 18 · `2xl` 22 · `3xl` 26 · `panel` 24 · `full` (a pill) |
| Surfaces | A card is `paper` with a 1 pt `border`. Shadows are `boxShadow` on both platforms: `shadow.float` (a control on the map), `shadow.elev` (a lifted panel), `shadow.rest` (a resting bordered tile) and `shadow.ring` (Search's ring) |
| Pressed | `pressedStyle`: scale to 0.98; a disabled control is at 60 percent (`disabledOpacity`). The spinner is a ring (`components/spinner.tsx`): 16, 24 or 32 with a 2, 2 or 3 pt ring, `fill` track and `ink` head, white on white at 40 percent on an ink fill, one turn a second |
| Motion | The system's transitions; own animations 150 or 250 ms, ease-out |

**Icons.** `Icon` draws every file in `assets/icons/` (lucide icons, plus Mesita's mark and Premier seal and the Google, Instagram and Facebook marks) through react-native-svg, from `src/components/icon-nodes.ts`, which `pnpm icons` writes and `pnpm lint` checks. It takes `strokeWidth`, default 1.75. A brand mark keeps its own colours, named by token in `theme.ts`.

How Home and Search are laid out: [16. Home, Search and the place cards](mobile-app-home-search-cards.md).

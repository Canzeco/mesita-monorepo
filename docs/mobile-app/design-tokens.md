# Design tokens

The values screens draw with, all in `shared/src/theme.ts`. Colours and radii come from `shared/src/design-tokens.ts` (`WEB_COLORS`, `WEB_RADII`: hand-owned copies of the web hosts' values); type and shadows are set in `theme.ts`; the brand's pink and type scale come from the generated `shared/src/generated/brand.ts`. How to use them is [Design system](design-system.md).

| Token | Value |
| --- | --- |
| `page`, `paper`, `fill` | #f2f2f2, #ffffff, #efefef |
| `ink`, `muted`, `border` | #171717, #5d5d5d, #dbdbdb (the hex of the web's oklch tokens) |
| `reserve` | #da3743, Reserve's red |
| `danger` | #e31418, the web's `--destructive` |
| `prepay`, `payBill`, `bid` | Buy Credits green #00d66f (ink words), Pay Bill black #0a0a0a, Bid Credits blue #2563eb on `bidSoft` #eff6ff |
| Premier | `premierGold` #e9c46a, the Premier pill, with `premierInk` and `onPremier` on it; `premier` #f4212e is the red seal after a place name |
| `meHero` | #141414, the dark ground some boxes keep (a place's Credits box, Pay's live and gift marks); Me › Instagram's box and the Pay Bill tile's mark are `wine` |
| `freshRow` | A pale brand-pink tint on a Monitor row a live re-read added |
| `businessColors` | The Business side's set over the same names: `wine` and the main action #940543, `menuGround` #141414, `page` paper, `hairline`, `wineWash` #fcf5f8 on the setup step to do now |
| Type | `text` holds the web's text sizes in points (size/line): `xs` 12/16 · `sm` 14/20 · `base` 16/24 · `lg` 18/28 · `xl` 20/28 · `2xl` 24/32 · `3xl` 30/36 · `4xl` 36/40 · `5xl` 48/48, and the web's own `meta` 10/14 · `label` 11/15.4 · `body` 13/19.5 · `eyebrow` 12/15.6 semibold, 0.14em, uppercase |
| Weights | Three: 400, 600, 700 (no medium; those three Inter weights are bundled). `tracking.tight` is -0.025em. The roles in `type` (`title`, `heading`, `body`, `label`, `small`, `caption`, …) are each one `text` step plus a weight. Android's font padding is off in `Text` |
| Spacing | `space`: 4 · 8 · 12 · 16 · 24 · 32 |
| Radii | The web hosts': `base` 4 · `sm` 10 · `md` 12 · `lg` 14 · `xl` 18 · `2xl` 22 · `3xl` 26 · `panel` 24 · `full` (a pill) |
| Surfaces | A card is `paper` with a 1pt `border`. Shadows are `boxShadow` on both platforms: `shadow.float` (a control on the map), `shadow.elev` (a lifted panel), `shadow.rest` (a resting tile), `shadow.ring` (Search's ring) |
| Pressed, disabled | `pressedStyle` scales to 0.98; a disabled control is at 60 percent (`disabledOpacity`) |
| Spinner | A ring (`components/spinner.tsx`): 16, 24 or 32 with a 2, 2 or 3pt ring, `fill` track and `ink` head (white at 40 percent on an ink fill), one turn a second |
| Motion | The system's transitions; own animations 150 or 250 ms, ease-out |

**Icons.** `Icon` draws every file in `shared/assets/icons/` (lucide icons, plus Mesita's mark, the Premier seal and the Google, Instagram and Facebook marks) through `react-native-svg`, from `shared/src/components/icon-nodes.ts`, which `pnpm icons` writes and `pnpm lint` checks. Its stroke defaults to 1.75 (`iconStroke`). A brand mark keeps its own colours, named by token in `theme.ts`.

**Location.** The Location page's cities wear no colour: each country is headed by its flag, so the theme has no country or region colours (MESITA-6959, [Home, Search and the place cards](home-search-cards.md#location)). `lensPill` and `lensPillInk` draw the pill on each Location card that names its lenses.

**Photo boxes.** Me › Plan's two photo boxes use `photoWash` (the white wash over Mesita Free's grey photo) and `photoShade` and `photoShadeLow` (the shades under Mesita One's words), MESITA-6959.

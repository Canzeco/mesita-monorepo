# Design tokens

The values screens draw with, all named in `shared/src/theme.ts`, every one a token of the design system ([Docs › Design › Design system](../design/design-system.md)). `theme.ts` reads them from `shared/src/generated/design-system.ts` (`DS`), which `deno task sync-design` writes from `assets/design-system/tokens.json`; nothing in the theme is typed by hand. The brand's Inter and Outfit names and the Beta tag still come from the generated `shared/src/generated/brand.ts`. How to use them is [Design system](design-system.md).

The theme keeps the screens' role names (`colors.prepay`, `type.title`, `radius.xl`) and gives each the system token of its meaning, so a screen changed no line when the phone moved onto the system (MESITA-7505).

| Token | Value |
| --- | --- |
| Greys | `page`, `paper`, `fill`, `bone` (fill-strong), `border`; `ink` is Mesita's warm dark, `muted` the second-level words |
| The main action | `reserve`, `brand`, `mesitaOne` are the system's `tint` (pink-500, dark words on it); a selected tab and a link are `tint-text` (pink-600) |
| Paying | `pay`, `payBill`, `action` are `ink`, the dark capsule, with `onDark` words |
| Vouchers and Buy Credits | `prepay` and the voucher roles are `buy-credits` green, its wash and its ink; green means nothing else |
| Bid Credits | `bid` and its washes are `bid-credits` blue; blue means nothing else |
| Gift Credits | `giftWash`, `giftInk` and the Gift Card face are the gift purples |
| Premier | `premierGold` and `premierInk`; the seal after a place name is gold too |
| Status | The five ticket tones (`statusGreen` … `statusRed` and their inks) |
| The map | `map*` take the system's `map-*` colours: ink dots, the purple dot for a place that is Premier or sells credits, the pink selected dot, a blue you-are-here dot |
| Other companies' marks | Google, Apple, Outlook, Visa, Mastercard, Amex, Stripe, Instagram, Facebook, WhatsApp, Messages, Uber Eats and OpenTable take the `mark-*` colours, only inside their marks |
| `businessColors`, `bandColors` | The Business side's sets over the same names: its wine is now pink-950 |
| Type | `text` keeps the old step names, each on the nearest system style: `meta`, `label` 11 · `xs` 12 · `body` 13 · `eyebrow` 13 semibold uppercase · `sm` 15 · `base` 16 · `lg` 17 · `xl` 20 · `2xl` 22 · `3xl` 28 · `4xl` 34 · `5xl` 44. Every role in `type` is one system style plus a weight (400, 600, 700); money roles use the money styles (17, 28, 44, 56), tabular. The family is the system font on iOS, Inter on Android |
| Spacing | `space`: 4 · 8 · 12 · 16 · 24 · 32 |
| Radii | `base` 6 · `sm` 8 · `md` 12 · `lg` and `xl` 16 · `2xl`, `3xl`, `panel` 22 · `full` (a capsule) |
| Shadows | The system's three: `float` and `elev` and `xl` are float, `rest`, `ring`, `sm` and `onPhoto` are card |
| Pressed, disabled | `pressedStyle` scales to 0.98; a disabled or sold-out control is at the system's 0.4 |
| Spinner | A ring (`components/spinner.tsx`): 16, 24 or 32 with a 2, 2 or 3pt ring, one turn a second |
| Motion | The system's transitions; own animations 150 or 250 ms, ease-out |

**Icons.** `Icon` draws every file in `shared/assets/icons/` (lucide icons, plus Mesita's mark, the Premier seal and the Google, Instagram and Facebook marks) through `react-native-svg`, from `shared/src/components/icon-nodes.ts`, which `pnpm icons` writes and `pnpm lint` checks. An icon no source names fails that check, so delete its file with its last use. Its stroke defaults to 1.75 (`iconStroke`). A brand mark keeps its own colours, the system's `mark-*` tokens. The three calendar marks are drawn in SVG, Apple's weekday and day included: their letters are part of the picture.

**Location.** The Location page's cities wear no colour: each country is headed by its flag. `lensPill` and `lensPillInk` (pink-50 under pink-700) draw the pill on each Location card that names its lenses.

**Photo boxes.** Over a photo the words are `onDark` and `onDarkMuted`, the shades `dim` and `scrim`; the photo veils run from `dim` to clear to `scrim`.

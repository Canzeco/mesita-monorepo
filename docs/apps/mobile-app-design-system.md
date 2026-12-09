# 9. Design system

> **The app follows the web guest app's design (Pato, 2026-11-25).** This wins over every other line of section 9 and over section 1's "not a port". What a guest sees (layout, what is on the screen and in what order, words, icons, colours, type, radii, spacing) came from the web guest app, `apps/web-consumer`; since that app was deleted (MESITA-6289, 2026-12-07) the phone app's own screens are the source. Since MESITA-5102 (Pato, 2026-11-28) the phone copies the web's look screen for screen; the bottom bar and every header are Mesita's. System pieces stay: alerts, the share sheet, push, permission prompts, the photo picker, the keyboard, picker wheels, swipe-back and Android back, haptics, the map's tiles. A native piece that makes a screen look unlike the web is restyled or rebuilt in React Native. No native header titles where the web has none; Home is the web's list of cards, never a photo wall. Code is still the app's own: no web file is copied and the layer rule stands. Checking is by code only: each wave posts a web-value vs phone-value table on its issue and a fresh reviewer checks it; no screenshot pairs are required.

- `src/theme.ts` holds the tokens in the table below. The brand's pink is generated into `src/generated/brand.ts` from `assets/brand/brand.json` by extending `scripts/sync-brand.ts`; it colors the mark and nothing else. The splash is a PNG rendered once from the brand's SVGs with the repo's local tool `scripts/render-brand-raster.mjs` and committed; like the repo's other raster exports it is not checked for drift in CI. The app icon is Pato's to choose (section 13): Docs › Design records the mark as undecided, so test builds wear the current one as a placeholder.
- Light theme only, as the web's law says: `userInterfaceStyle: "light"` in `app.config.ts` and a dark status bar text (light only over a dark top: the signed-out photo and Home's ink header row), so the system's pickers, sheets and keyboard stay light on a phone set to dark. Tokens are semantic so a dark set can be added without touching a screen.
- The guest app is achromatic, as Docs › Design § D says of the web's: ink on white and grey. Color appears only where it means something (Reserve red, Prepay, Pay, VIP gold on black, danger).
- System pieces follow the platform; everything else is Mesita's. An alert, the share sheet, a picker wheel and the keyboard look like iPhone on iPhone and like Android on Android, and that difference is accepted. The bottom bar and the headers look like the web on both.
- `src/components/`: Foundation writes only what its own screens use (`Text`, `Button`, `Screen` for safe area, scroll and keyboard, `Card`, `Row`, `Field`, `ErrorState`, `EmptyState`, `Skeleton`). The rest of the expected set (`Avatar`, `Badge`, `Chip`, `Tile`, `Table`, `Money`, `MoneyResult`, `PermissionState`, `GoneState`, `SignInInvite`) is written by the first step that needs each. Built on React Native and `@expo/ui` (its pickers, menus, date pickers and sheets are used as they come, not redrawn). Every layout flexes: SDK 58 apps are resizable, so no screen assumes a fixed width.
- Expo UI is new (stable since SDK 56). If it cannot do something the product requires, the fallback is React Native's own control, with the reason written in the package law. The bottom bar left native tabs for Expo Router's JavaScript `Tabs` under MESITA-5102, so it can copy the web.
- A screen never writes a raw color, a raw font size or a margin off the scale. ESLint flags color literals outside `theme.ts` and `generated/`.
- Pato's standing design rules are properties of the primitives, not things each screen remembers: equal insets on every side (`Card`, `Screen`), full width by default, few type sizes (the six roles), rows in one card instead of tile grids (`Row` in `Card`), tables for rows of numbers.
- Accessibility: Dynamic Type on, capped at 1.3 times; every pressable has a label and a 44 pt target; color is never the only signal (each product also has its own symbol); own animations stop under Reduce Motion; the QR is labelled "Your pay code. Show it to the waiter."
- Phones only, portrait. `supportsTablet` is off. A wider or unfolded phone stretches the same full-width layout: Pato's rule is that one column means full width.
- Language is English. Money is printed by the shared `moneyLabel` (`src/generated/shared/lib/money.ts`), the web's own formatter: "\$1,200.00MX", always two decimals. No feature writes its own. Times are 12-hour and in the place's time zone, labelled when the phone's differs.

**Visual-parity pass (MESITA-6295, 2026-12-07).** MESITA-6292/6293 ported the web's logic but kept the phone's existing (flatter) look; this closed the gap, screen by screen, against the archived `apps/web-consumer` source: Me's hub tiles gained `shadow.rest`; `SettingsGroup` gained a 1 pt `border` and hairline dividers between its rows (it was a borderless, undivided box, reading as a plain list); a Settings row that leaves the app shows `arrow-up-right`, never a chevron (`SettingsRow`'s `external` prop). Tickets' tab bar was a bare underline — it now uses the same pill-segmented control as Bookings (`src/components/segmented-bar.tsx`, shared so the two screens one tab apart read the same), and its rows sit in one bordered card split by hairlines, not a loosely spaced list. The Loyalty Card and the packed Gift Card (`src/components/gift-card-face.tsx`) draw their web gradients (`react-native-svg`, no new native dependency): pink-500→pink-800 with a diagonal sheen for the Loyalty Card; a wine-red face with a gold ribbon cross and bow for the Gift Card, in place of both cards' earlier flat fills. Pay's Buy Credits tile takes a black bubble (`colors.ink`), matching Pay Bill's, not a white one. Me's Referrals row (renamed from "Partners", user-facing only — the key, route and copy elsewhere stay "partners") gained a quiet grey "Business" shortcut at its right, opening `business.mesita.ai`.

**Me's ink card (MESITA-6332, 2026-12-07).** Pato: "use better colors and background … make the buttons smaller"; he picked the ink card over two pinks. Me's page ground is white `paper`, not `page`. One card on `colors.meHero` (#141414, the VIP black) with `radius.panel` and 16 in replaces the three centred boxes (photo, name box, Instagram box). The photo is 60 inside a 2 pt `brand` pink ring on the left, and its camera badge is white with an ink glyph. Without a photo, the name's initial shows in white on `meHeroAvatar` (#2a2a2a). Beside the photo, the name is `title` in white with a chevron and opens Profile. Under it, the handle is `small` at `onInkSoft` and opens Instagram, and its mark is `InstagramMark`'s `onDark` (a white circle, ink ✓). The ten cells are 48 pt: a 28 chip with a 16 icon, `radius.xl`, a border and no shadow. They lost the `shadow.rest` MESITA-6295 gave them and stay achromatic (MESITA-3579).

The tokens are [9.1 Design tokens](mobile-app-design-tokens.md); the loading, empty, error and failure states are [9.2 Screen states](mobile-app-screen-states.md).

## Chrome

- Every header is Mesita's (`headerOptions.header` in `src/components/header.tsx`), copied from the web's `ScreenHeader`: a 44pt bordered back square with ChevronLeft, a centred 20pt title, a right slot. Screens only name their title (the place, "Reservation", "Wallet"); no large titles. A modal task has ✕ on the left on both platforms, as the web places it.
- Home's header row is dark (MESITA-6503, the web's MESITA-6502 `.guest-dark` row): `HomeHeader` (`src/features/discovery/components/home-header.tsx`) is `colors.ink` from the screen's top edge (the safe-area strip too) to its foot, its hairline ink so it melts in; the word Mesita and its Beta tag are `paper`; the location box keeps its light `fill` grey (red `dangerSoft` when there is no location). The status bar shows light content on Home: `statusBarStyle: "light"` on `(home)/index` and on `(tabs)` while Home is the focused tab (`app/_layout.tsx`). Only Home's row: every other header stays white, and the lens bar, families and cards below it do not change.
- Search has no native search bar; it draws the web's.
- Inputs set `letterSpacing: 0` (iOS reuses views, MESITA-6335).
- The bottom bar is Mesita's (`src/components/tab-bar.tsx`), copied from the web's `BottomNav.tsx`: Home · Search · Pay · Bookings · Me, signed out Home · Search · Sign, in the web's lucide icons. The lit item is an ink circle with a 32×4 bar on top. Me wears the guest's photo and the web's count bubble, which counts notices this device has not shown and clears when Notifications opens. Pay's code and receipt hide the bar, as on the web, and so does an open keyboard. Tapping the current tab again does what the system does.
- No toasts. A brief confirmation is the control's own text changing ("Saved", "Copied") with a haptic; a destructive yes or no is a system alert.
- Haptics: success when a task finishes, warning on a refusal, selection on a chip.

## Web pattern to native pattern

A build step reads a web screen and translates it by this table, so every builder translates the same way.

| On the web | In the app |
| --- | --- |
| A panel sliding over the page (`@modal` intercept) | A root stack push |
| A sheet, a centred window | `formSheet`; information only: a system alert or a pushed page |
| Pills that switch a view (up to four) | The system's segmented control |
| A row of filter pills (more than four, or scrolling) | `Chip` in a horizontal row |
| A 3:2 tile | `Tile` |
| A table of numbers | `Table`: label left, tabular figure right, at most three columns; wider data becomes rows |
| The toaster | The control's own text and a haptic |
| A yes or no dialog | A system alert |
| A ⋯ menu, a date or time field, a country picker | Expo UI's menu, date picker, picker |
| The 3-column photo wall | FlashList, three square columns, a 1 pt gap; the tile is `fill` until its photo fades in |
| A button fixed to the foot of a form | `Screen`'s footer slot, which stays above the keyboard |
| The map with a rail of place cards | A full-screen map with the same horizontal rail above the tab bar; a typed search replaces the map with a results list. No draggable sheet |

History: a table of the goal-0 screens as they stood on 2026-11-24 was here; the screens have moved on and the per-screen pages of A2 hold them now.

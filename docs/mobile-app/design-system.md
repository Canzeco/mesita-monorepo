# Design system

**The phone app sets the guest look, and the web copies it.** The look is achromatic (ink on white and grey, one font, Inter) with colour only where it names an action. The bottom bar and every header are Mesita's own, drawn; the system keeps its own pieces: alerts, the share sheet, push, permission prompts, the photo picker, the keyboard, picker wheels, swipe-back and Android Back, haptics and the map's tiles. The Business side keeps the web's function in this app's look ([Two sides](business-side.md)). The values are [Design tokens](design-tokens.md); loading and failure states are [Screen states](screen-states.md); the brand law is [Brand](../brand/README.md).

## The rules

- **Tokens only.** `src/theme.ts` holds the tokens. The brand's pink and type scale are generated into `src/generated/brand.ts` from `assets/brand/brand.json` by `deno task sync-brand`. A screen never writes a raw colour, a raw font size or a margin off the scale; ESLint refuses a colour literal outside `theme.ts`, `design-tokens.ts` and `generated/`.
- **Light only.** `userInterfaceStyle: "light"` in `app.config.ts`, so the system's pickers, sheets and keyboard stay light on a phone set to dark. Status bar text is dark, light only over a dark top (the signed-out photo and Home's ink header). Tokens are semantic, so a dark set could be added without touching a screen.
- **Colour means an action.** Reserve red, Buy Credits green, Pay Bill black, Bid Credits blue, Premier gold, the brand's pink, danger. Each product also has its own symbol, so colour is never the only signal.
- **Primitives carry the design rules.** `src/components/` holds `Text`, `Button`, `Screen` (safe area, scroll and keyboard), `Card`, `Row`, `Field`, `Sheet`, `Window`, `Header`, `TabBar`, `ErrorState`, `EmptyState`, `Skeleton`, `Spinner`, `Badge`, `StatusBox`, `SegmentedBar`, `SettingsGroup` and `SettingsRow`, `Icon`, and the Business kit ([The Business side, page by page](business-pages.md)). Pato's standing rules live in them, not in each screen: equal insets on every side, full width by default, few type sizes, rows in one card instead of tile grids, tables for rows of numbers. A new primitive is written by the first screen that needs it.
- **Phones only, portrait.** `supportsTablet` is off. SDK 58 apps are resizable, so every layout flexes: a wider or unfolded phone stretches the same full-width column.
- **Accessibility.** Dynamic Type on, capped at 1.3 times (`maxFontSizeMultiplier`); every pressable has a label and a 44pt target; own animations stop under Reduce Motion; the QR is labelled "Your pay code. Show it to the waiter."
- **Three languages.** English, Spanish (Mexico) and Portuguese (Brazil), in `src/lib/i18n/locales/` ([Languages](../languages/README.md)). Product names and ticket-status words stay English in every language. Money prints through the shared `moneyLabel` ([Data: money](data-money.md)). Times read in the place's time zone.

## Chrome

- **Headers.** Every header is Mesita's (`headerOptions.header` in `src/components/header.tsx`): a 44pt bordered back square with a chevron, a centred 20pt title, a right slot. Screens only name their title; no large titles. A modal task has ✕ on the left on both platforms. A route that hides the shared header must pad the status bar itself (`lint/check-top-band.mjs`).
- **Home's header row is dark.** `HomeHeader` (`features/discovery/components/home-header.tsx`) is ink from the screen's top edge to its foot, its hairline ink too; the wordmark and Beta tag are white; the location box stays light grey (danger red when there is no location). Every other header is white.
- **Search** draws its own search bar; there is no native one.
- **Inputs** set `letterSpacing: 0`, because iOS reuses views.
- **The bottom bar** (`src/components/tab-bar.tsx`): Home · Search · Pay · Me, signed out Home · Search · Sign, in lucide icons. The lit item is an ink circle with a 32×4 bar on top. Me wears the guest's photo and a count bubble of notices this device has not shown, cleared when Notifications opens. Pay's code and receipt hide the bar, and so does an open keyboard.
- **Windows.** A passing choice (Categories, Location, Welcome) is a `Window`: a floating card over the dimmed screen.
- **One toast** (`src/lib/toast.ts`, drawn by `components/toast.tsx`): the app's one passing line ("Reservation cancelled.", "Liked"), 2,600 ms, one at a time. Otherwise a brief confirmation is the control's own text changing ("Saved", "Copied") with a haptic; a destructive yes or no is a system alert.
- **Haptics.** Success when a task finishes, warning on a refusal, selection on a chip.

## Recurring pieces

- **Settings rows.** `SettingsGroup` is a card with a 1pt border and hairlines between rows. A row that leaves the app shows `arrow-up-right`, never a chevron (`SettingsRow`'s `external`).
- **Segmented bar.** Tickets and Bookings share one pill control (`src/components/segmented-bar.tsx`); their rows sit in one bordered card split by hairlines.
- **Card faces.** The Loyalty Card and the packed Gift Card (`src/components/gift-card-face.tsx`) draw gradients with `react-native-svg`: brand pink to deep wine with a diagonal sheen for the Loyalty Card; a wine face with a gold ribbon and bow for the Gift Card.
- **Me.** White ground. One ink card (`colors.meHero`, `radius.panel`) holds the photo (60pt, in a 2pt pink ring, with a camera badge; without a photo, the initial on `meHeroAvatar`), the name with a chevron to Profile, and under it the Instagram handle. Ten tiles follow in pairs (`ME_TILES` in `features/settings/screens/me-screen.tsx`, MESITA-6716: Profile · Plan, Instagram · Phone, Notifications · Reservations, Liked · Tickets, Business · Settings), each 48pt with a 28pt icon chip, a border and no shadow. Reservations opens `/me/bookings`; Business switches to the Business side. Then one Referrals box (its route and code say `partners`) on the ink card's ground, corners and height; no pink. What each tile opens is [Consumers › Me](../consumers/README.md).

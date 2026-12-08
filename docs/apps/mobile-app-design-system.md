# 9. Design system

> **The app follows the web guest app's design (Pato, 2026-11-25).** This wins over every other line of section 9 and over section 1's "not a port". What a guest sees (layout, what is on the screen and in what order, words, icons, colours, type, radii, spacing) came from the web screen in section A and its source in `apps/web-consumer`; since that app was deleted (MESITA-6289, 2026-12-07) the phone app's own screens are the source. Since MESITA-5102 (Pato, 2026-11-28) the phone copies the web's look screen for screen; the bottom bar and every header are Mesita's. System pieces stay: alerts, the share sheet, push, permission prompts, the photo picker, the keyboard, picker wheels, swipe-back and Android back, haptics, the map's tiles. A native piece that makes a screen look unlike the web is restyled or rebuilt in React Native. No native header titles where the web has none; Home is the web's list of cards, never a photo wall. Code is still the app's own: no web file is copied and the layer rule stands. Checking is by code only: each wave posts a web-value vs phone-value table on its issue and a fresh reviewer checks it; no screenshot pairs are required.

- `src/theme.ts` holds the tokens in the table below. The brand's pink is generated into `src/generated/brand.ts` from `assets/brand/brand.json` by extending `scripts/sync-brand.ts`; it colors the mark and nothing else. The splash is a PNG rendered once from the brand's SVGs with the repo's local tool `scripts/render-brand-raster.mjs` and committed; like the repo's other raster exports it is not checked for drift in CI. The app icon is Pato's to choose (section 13): Docs › Design records the mark as undecided, so test builds wear the current one as a placeholder.
- Light theme only, as the web's law says: `userInterfaceStyle: "light"` in `app.config.ts` and a dark status bar text, so the system's pickers, sheets and keyboard stay light on a phone set to dark. Tokens are semantic so a dark set can be added without touching a screen.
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

## Tokens

| Token | Value |
| --- | --- |
| `page`, `paper`, `fill` | #f2f2f2, #ffffff, #efefef |
| `ink`, `muted`, `border` | #171717, #5d5d5d, #dbdbdb (each the hex of the web's oklch token, MESITA-5107) |
| `reserve`, `danger`, `vip` | #da3743, the web's `--destructive`, #e9c46a on #141414 |
| `prepay`, `pay` | The web's two offer colors on the day Foundation is built, copied once |
| Type roles (size / line, weight) | `text` holds the web's text classes in use, size/line in points: Tailwind's `xs` 12/16 · `sm` 14/20 · `base` 16/24 · `lg` 18/28 · `xl` 20/28 · `2xl` 24/32 · `3xl` 30/36 · `4xl` 36/40 · `5xl` 48/48, and globals.css's `meta` 10/14 · `label` 11/15.4 · `body` 13/19.5 · `eyebrow` 12/15.6 semibold, 0.14em, uppercase. `weight` is the web's three: 400, 600, 700 (no medium; Inter 400, 600 and 700 are bundled). `tracking.tight` is -0.025em. Today's roles (`title`, `heading`, `body`, `label`, `small`, `caption`, …) are each one `text` step plus a weight; a screen moves to `text` and `weight` in its own wave. Android's font padding is off in `Text`. |
| Spacing | 4 · 8 · 12 · 16 · 24 · 32 |
| Radii | The web's names and values: `base` 4 · `sm` 5 · `md` 6 · `lg` 8 · `xl` 10 · `2xl` 12 · `3xl` 14 · `panel` 24 (a window) · `full` (a pill) |
| Surfaces | A card is `paper` with a 1 pt `border`. Three shadows, as `boxShadow` on both platforms: `shadow.float` (the web's shadow-float, a control on the map), `shadow.elev` (shadow-elev, a lifted panel) and `shadow.rest` (shadow-rest, a resting bordered tile; Me's hub grid wore it from MESITA-6295 until MESITA-6332) |
| Pressed | `pressedStyle`: scale to 0.98, the web's `active:scale-[0.98]`; a disabled control is at 60 percent (`disabledOpacity`). The spinner is the web's ring (`components/spinner.tsx`): 16, 24 or 32 with a 2, 2 or 3 pt ring, `fill` track and `ink` head, white on white at 40 percent on an ink fill, one turn a second |
| Motion | The system's transitions; own animations 150 or 250 ms, ease-out |

**Old to new token names (MESITA-5107, 2026-11-28).** Corners: `control` → `lg` (8), `field` → `xl` (12 → 10), `card` → `2xl` (16 → 12), `phone` → `3xl` (14); `panel` stays 24. Press: `pressedOpacity` (0.7) → `pressedStyle` (scale 0.98). The type roles kept their names; their line heights now come from the web's classes (body 16/22 → 16/24, heading 18/24 → 18/28, title 24/30 → 24/32). Colors and radii live in `src/design-tokens.ts` (generated from the web's `globals.css` until MESITA-6289 deleted that app, hand-owned since), type and shadows in `theme.ts`; the token table on MESITA-5107 cites each web line.

**Icons.** `Icon` draws every file in `assets/icons/` (lucide-static 1.80.0, every lucide icon the web imports, plus Mesita's mark and Premier seal and the Google, Instagram and Facebook marks) through react-native-svg, from `src/components/icon-nodes.ts`, which `pnpm icons` writes and `pnpm lint` checks. It takes `strokeWidth`, default 1.75; the call sites that existed before MESITA-5107 pass 2.25, the weight the old files were drawn at. A brand mark keeps its own colours, named by token in `theme.ts`.

**Home (MESITA-5110, 2026-11-28).** Home copies the web's Home from code: the white header (wordmark 30/30, the location box; a 32 × 144 round skeleton while the device's storage answers), then the web's two bars (MESITA-5176): Nearby · Popular · Social, three equal segments, each with its icon (pin, star, face) and since MESITA-5177 a rounded box like Menu, not a pill: the chosen one ink, the rest white with the category circles' hairline ring; under it the families row, hidden on Social (Menu pinned and square, then All with a fork-and-knife icon, the ⭐ mark before MESITA-5177, and every family; the chosen chip scrolls into view 8 in; Menu turns ink with an X while Categories is up, and is red only while a real family is chosen; a family narrows the chosen lens, each lens × family pair its own list; Home opens on Nearby · All), then one column of place rows, 8 apart and 8 in. A row is the web's PlaceRowCard: the photo square on the left (the row's minimum; a Google-only place shows no photo, and a missing photo shows the category's emoji or the name's initial), with Premier at its top-left (Save's width), the guest's credit there at its top-right (MESITA-5136, web and phone, Pato 2026-11-28: "right top corner for amount … a small credit card with balance black background, white text": a black chip, white 12px semibold, Premier's height, at most the other half of the row, the Wallet's spendable_cents as "\$250.00MX" from one consumer-wallet-get read per screen; signed out or \$0 shows nothing; Search's map card wears a smaller one at its thumb's top-right) and Prepay X% · Pay Y% straight along its bottom, each percent in a small black box (MESITA-5128; the cells size as CSS does: halves, else the wider at its minimum, else they stack); the green Prepay box reads "Prepay +50%", with no "Bonus" in the percent box since MESITA-5177 (2026-11-29, web and phone). The info box on the right grows with its facts: name 16/22, three fact lines, then Reserve (full width, when the place takes reservations and has a phone) and Save · Share, or one Generate Profile for a Google-only place. The temporary score label follows Discovery's Score overlay switch, on Saved too; its Lane line reads Nearby, Popular, Nearby Premier or Popular Premier (MESITA-5176). Social is the top bar's third segment: its feed shows under Home's header and bars; the Places | Social row is gone. Categories: Saved | All, then the families five across (Nearby, Popular and Social left it, MESITA-5176); Search's window has All only (MESITA-5199). Loading is the web's silhouette (strip and four rows, pulsing); no location is the web's gate (one ink button, at most 320 wide, on the grey). The catalog parser reads `offers`, `googleOnly`/`from_google`, `google_place_id`, the web's rating, price and hours fallbacks, `area`, `lane`, `preShuffle` and `showScores`. Not copied yet: Booking/Booked on Reserve, per-chip scroll restore, the `seen` and shuffle-seed request fields, distance from the device's own fix, analytics and Premier ad beacons; Generate Profile opens the phone's confirm sheet. Search is MESITA-5130.

**Search (MESITA-5130, 2026-11-28).** Search copies the web's Search from code. The map is the page. Floating on it: the white bar (Locate · the field with Clear · AI, the border turns ink while typing), then Menu pinned and the chips sliding beside it (Nearby, Popular, the families; no Saved, no Social). Search keeps its own chip, All at first (MESITA-5199: no Nearby or Popular on the map). The sight is the middle of the clear window between the chips and the cards. The ring is 90% of that window's smaller side, pulsing while a load runs. A load goes out at the sight with the clear window as `bounds`, so the server's circle is the ring. A pan reloads when the map rests, at most once every `reloadIdleSec` and only past `reloadMinViewportPct` of the last screen; any move cancels a pending reload, and a failed load keeps the last set on screen. Pins: a 7-radius disc with a white stroke (selected purple, Premier red), small dots nobody taps, names from zoom 14 that never overlap (the selected one always wins), drawn under the pins. A pin tap selects, then flies to the sight, then opens; no tap moves the camera natively (`moveOnMarkerPress` off; on iPhone the map's own tap finds the nearest pin). The rail: one card a page (the width less 48, 3 in), centred, the Add card first and off-screen to the left, resting on the selected card for each new set; swiping it selects the pin. A card is the web's RailCard. Since MESITA-5175 (Pato 2026-11-29, his sketch: "make this box smaller … photo must be 5x, and then other must be 8x. Like fibonacci ratio") it is photo 5 to info 8, web and phone: the photo as tall as the info side (no square), Premier's gold box along the photo's bottom, a one-line name, two fact lines (price · category; distance · ★ rating · Open or Closed, no review count and no hour on this card), Reserve | Buy Credits on one row (both their word alone, no marks, since MESITA-5539), Save | Share under it; the black Add card ("Add a new place to Mesita") is exactly the place cards' height since MESITA-5177 (the rail's pages stretch), and since MESITA-5292 (2026-11-30, web and phone; Pato: "the add new place must always be same size, even when no places") the same size alone in an empty area too: a hidden place-card skeleton sizes it there, so only its line differs ("Nothing here yet."); it kept a taller 13:6 shape there before. It was half photo, half info over a square (MESITA-5171), and before that: the band (Premier · Reserve · Prepay X% · Pay Y%, each percent in a black box, sharing the row as the CSS grid does), the photo a third of the card, name, \$\$ · category, ★ rating · Open, grey Save · Share. Typing shows the web's results box (Open or Generate on each place, a map icon on each location) and the results' pins in place of the catalog's. A place pick anchors the map there and is card one until a load lands 0.4 km away. A location pick fits that location's extent. The search session token is renewed after every pick or clear. Add opens with the map's point as its search bias; while Charge to add a place is on, the Add screen says "Adding places isn't available in the app." and links nowhere (MESITA-5885). Loading is the web's skeleton (bar, chip placeholders at the real widths, two cards). Not copied: the locate refusal is a system alert with phone words (the web's toast speaks of a browser); unselected pin names at weight 400 (Inter 500 is not bundled); the 2 px text stroke is four white offset copies; no backdrop blur; analytics and Premier ad beacons.

## Chrome

- Every header is Mesita's (`headerOptions.header` in `src/components/header.tsx`), copied from the web's `ScreenHeader`: a 44pt bordered back square with ChevronLeft, a centred 20pt title, a right slot. Screens only name their title (the place, "Reservation", "Wallet"); no large titles. A modal task has ✕ on the left on both platforms, as the web places it.
- Search has no native search bar; it draws the web's.
- Inputs set `letterSpacing: 0` (iOS reuses views, MESITA-6335).
- The bottom bar is Mesita's (`src/components/tab-bar.tsx`), copied from the web's `BottomNav.tsx`: Home · Search · Pay · Bookings · Me, signed out Home · Search · Sign, in the web's lucide icons. The lit item is an ink circle with a 32×4 bar on top. Me wears the guest's photo and the web's count bubble, which counts notices this device has not shown and clears when Notifications opens. Pay's code and receipt hide the bar, as on the web, and so does an open keyboard. Tapping the current tab again does what the system does.
- No toasts. A brief confirmation is the control's own text changing ("Saved", "Copied") with a haptic; a destructive yes or no is a system alert.
- Haptics: success when a task finishes, warning on a refusal, selection on a chip.

## States every screen has

| State | What the guest sees | Owner |
| --- | --- | --- |
| First load | A skeleton of the screen; never a full-screen spinner. A spinner lives only inside a pressed button | `Skeleton` |
| Empty | Every page or tab with nothing to list looks like Liked (MESITA-6344): an icon in a grey square, a title, one line of what lands here, at most one action, on white. Bookings, Notifications, Tickets, Refunds, the Social feed and a person's Liked/Viewed all use it. A line inside a card (Loyalty Card, Referrals) stays a line; Choose location is a gate, not an empty page | `EmptyState` |
| Error on first read | What failed and Try again | `ErrorState` |
| Offline on first read | "No connection", Try again | `ErrorState`, offline variant |
| Offline with persisted data | The data, captioned "Last updated" with its time; a money button still tries, and says "No connection" if the try fails | The screen |
| Refresh | Pull to refresh on every list; a failed refresh keeps the list | The system control |
| A status the app does not know | A neutral badge with the server's label if it sent one, no actions, "Update Mesita to see this" | `Badge` |
| Gone (a deleted place, a claimed or expired gift, an expired join link, someone else's receipt) | "This is no longer available" and a way Home | `GoneState` |
| Permission not given | Asked at the moment of use, never at launch. Denied: what it is for, and Open Settings. Approximate location and limited photos both work | `PermissionState` |
| Anonymous on a member tab | One line of what the tab is for and Sign in | `SignInInvite` |
| Money result | Paid; cancelled (not an error, back to the screen); failed, with the server's sentence; outcome unknown ("We could not confirm this. Checking."), then the truth, or "Check your wallet before trying again"; paid with the bonus still arriving | `MoneyResult` |

Sign-in: the country code defaults from the phone's region; the chip reads "+52 ⌄", no flag (iOS drew the emoji as "?"), and opens the app's own sheet, one card of rows "Mexico +52" with a check on the current one, the same chip in Me › Phone (MESITA-6326); a wrong and an expired code share one message; Resend appears after its timer; too many tries says so; the code field autofills from the SMS on both platforms (`textContentType="oneTimeCode"`, `autoComplete="sms-otp"`); "Wrong number?" returns to the phone step. Onboarding: field errors inline, a failed save keeps what was typed, the minimum age is 14.

The gate and failure states are reached without touching production: jest renders each screen from props in every state of the table above (it asserts that the screen renders, never its layout or copy), and in a bundle built with `EXPO_PUBLIC_PAIR_STATES=1` (the `development` and `simulator` profiles; never TestFlight or the store) the link `mesita://gate/update` (or `suspended`, `onboarding`, `open`) forces a gate, so `update` and `suspended` can be screenshotted (`readLink(…, PAIR_STATES_ON)` in `+native-intent.tsx`). The Android Maestro runs in step-end and screens use `simulator` builds for that reason. The development variant's scheme is `mesita-dev`. Every other bundle ignores the argument.

The gate screens have states too. `update`: downloading; download failed (Try again and the store button); nothing to download, or still refused after updating (the store button, never a loop; before a store release exists the button opens TestFlight or the APK page for that variant). Starting: if the device's own storage has not answered in 5 seconds the app opens as anonymous, reports `storage_slow`, and adopts the session if it arrives late. `suspended`: the server's sentence, the support address as a mail link, Sign out, Delete account.

The pay screens, where signal is worst:

| Screen | State | What the guest sees |
| --- | --- | --- |
| `pay/code` | Waiting | The code, large, on a white field, with the time it has left; brightness raised, restored on leaving and whenever the app leaves the front |
| `pay/code` | No signal, code already minted | The same code until it expires: it was minted online and the waiter's scan needs the waiter's signal, not the guest's |
| `pay/code` | No signal, nothing minted | "No connection. Your code needs one." Try again, and "You can also pay the waiter directly." |
| `pay/code` | Expired | A new code is minted at once when online |
| `pay/code` | Bill arrives | Moves to the bill by itself, with a haptic |
| `pay/bill` | Waiting on either side | Who has confirmed and who has not; it re-reads while open and at once when the app returns to the front |
| `pay/bill` | Paid | The receipt |

A crash in one screen never takes the app down: the root, every nested layout and every route export `RouteError` as their `ErrorBoundary`, which shows that screen's error state and reports it while the tab bar and the screens around it keep working. `lint/layers.mjs` refuses a route or layout without it (Expo Router's `+` files excepted).

Account deletion shows, before the guest confirms, the credits they hold at each place and the server's statement of what happens to them.

**Pay, place and Bookings behaviour (MESITA-5994).**

- Social, both feeds (Home › Social and a place's Social tab), pages with one cursor in `src/lib/activity-paging.ts`: `before` (the server's `next`) and `shown` (events already held), sent on every page as the web's `lib/api/activity.ts` does. A signed-out visitor is paged by `shown` alone.
- Pay's pending ticket row is a button whose label reads the place, the state line and the amount. Signed out, Pay shows the web's sign-in line (`signIn.valueLine`). The places search field is labelled.
- The receipt shows the date and the time. It uses the market zone (America/Mexico_City), because `consumer-payment-get` sends no place time zone. Every status and the Paid/Refunded lines come from the i18n catalog, never the raw server word.
- Add a place waits 250 ms before it looks a name up, drops answers older than the latest, and disables its rows while an add runs.
- The menu viewer lays the image out at the zoom size inside scroll views in both directions, so a zoomed menu pans on iPhone and Android.
- Offers' help text takes its wait from the server's `bonus_after_sec` (`bonusWaitSpan`).
- Contact links open https only, and each service row opens only its own domain or a subdomain. The phone row opens `tel:` with digits only. WhatsApp and Instagram show their own marks; Facebook and Website show the facebook and globe icons. Every link goes through `openExternal`.
- The place's Off and More sheets have a scrim behind the card, so tapping the card does not close them. The Maps tile is hidden when the place has no lat/lng.
- Bookings read a live clock (`useNow`): it updates on focus, when the app returns to the front and every 60 s, on the list and on a reservation. Rows are buttons labelled with place, time and status. A failed action shows as a danger alert.
- Keep in your calendar shows an error when turning a calendar on fails or the calendar app does not open, marks a calendar added only after it opened, and shows a danger line with Try again when its first read fails.

## The phone says when something fails (MESITA-5990)

- **Outbound links** go through one helper, `src/lib/open-external.ts` `openExternal(url)`; no screen calls `Linking.openURL` itself. It shows an alert when nothing on the phone can open the link and returns whether it opened.
- **Delete account** is busy while the request runs; a refusal or failed request shows the alert "Your account wasn't deleted" with the server's message, or "No connection." offline. Credits held are listed one line per currency (`creditsHeld` returns a total per currency), never added across currencies.
- **Instagram**: tapping the code copies it (expo-clipboard). "Send my code" marks the code sent only after the link opens. Remove is busy while it runs.
- **Phone number**: after a right code, a failed profile re-read says so and offers Try again. Resend waits `RESEND_SECONDS` (60, from `features/auth`), sign-in's countdown. The dial code starts at the saved number's country.
- **Payment methods**: a card row is a plain View with two sibling controls, Open and Make default, so a screen reader reaches the radio.
- **Plan**: the perk line reads the server's `cap`, never fixed numbers.
- **Tickets** follows a new `?tab` link while open; a missing visit or saved card shows an EmptyState with the way back to Tickets.
- Block, Report and the Social feed: see Social › Block and report.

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

## The screens of goal 0, as they are on 2026-11-24

| Screen | On top | The one primary action | Below |
| --- | --- | --- | --- |
| Home | The chosen location and the families | Open a place | One column of place rows: photo square left, info right (MESITA-5110) |
| Place | Its photos, name and facts (open, distance, rating, price) | Reserve | Offers, menu, hours and location, links |
| Reserve | The time | Reserve | Details, then a preview of what will be sent |
| Pay (titled as the web titles it that day) | Prepay and Pay, side by side | Pay: show the code to the waiter | The credits held, and a way to Tickets |
| The code, then the bill | The code; then the bill's amount | Confirm the payment | Who has confirmed, and the offer applied |

Three screens hold gifts and each has one job: `me/gifts` lists the places where the guest holds credit they can give; `me/tickets/gift/[giftId]` is one gift already sent or received; `wallet/gift/[token]` is a friend's link being claimed. A receipt links to its ticket under Me, and the Pay screen links to Tickets.

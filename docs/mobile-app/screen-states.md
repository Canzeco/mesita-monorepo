# Screen states

Every screen draws the same small set of states: a skeleton while it first loads, an empty state, an error with Try again, an offline variant, and, for money, an honest "we could not confirm this" while it checks. A crash in one screen never takes the app down. This page lists those states, the gate screens' own states, the pay screens' states where signal is worst, and how the phone says something failed. The rest of the design system is [Design system](design-system.md).

## States every screen has

| State | What the guest sees | Owner |
| --- | --- | --- |
| First load | A skeleton in the screen's shape. A page with no shape to show yet draws one spinner in its middle, never one blank grey block (Pato, MESITA-7143) | `Skeleton`, `PageLoading` |
| Empty | The system's EmptyState (MESITA-7526): a 56pt `tint-soft` chip with a 28pt icon, a 20pt semibold title, one 15pt muted line, at most one `primary` action, centred on white | `EmptyState` |
| Error on first read | The same in its error look: a grey chip, what failed, a tinted Try again, and the request id under it in mono for the log line | `ErrorState` |
| Offline on first read | "No connection", Try again | `ErrorState`, offline variant |
| Offline with persisted data | The data, captioned "Last updated" with its time; a money button still tries and says "No connection" if it fails | The screen |
| Typing | The keyboard never covers the field being typed in nor its button; a tap on a button works with the keyboard up (MESITA-7143) | `Screen`, `FormScroll`, `Sheet` |
| Refresh | Pull to refresh on every list; a failed refresh keeps the list | The system control |
| A status the app does not know | The status the shared catalog reads from the rest of the row, so a status box is never blank (`statusFrom` in `shared/src/lib/ticket-status.ts`) | `StatusBox` |
| Gone (a deleted place, a claimed or expired gift, an expired join link, someone else's receipt) | "This is no longer available" and a way Home | The screen |
| Permission not given | Asked at the moment of use, never at launch. Denied: what it is for, and Open Settings. Approximate location and limited photos both work | The screen |
| Money result | Paid; cancelled (not an error, back to the screen); failed, with the server's sentence; outcome unknown ("We could not confirm this. Checking."), then the truth or "Check your wallet before trying again"; paid with the bonus still arriving | The money screen |

**Crashes stay local.** The root, every layout and every route export `RouteError` as their `ErrorBoundary`. It shows that screen's error state and reports it, while the tab bar and the screens around it keep working. `lint/layers.mjs` refuses a route or layout without it.

## Sign-in and onboarding

Sign-in opens on the ways in (Apple on iPhone, Google, phone). On the phone step the country code defaults from the phone's region; the chip reads "+52 ⌄" with no flag (iOS drew the emoji as "?") and opens the app's own country sheet, the same chip as the Phone page. A wrong and an expired code share one message; Resend appears after 60 seconds (`RESEND_SECONDS`); too many tries says so; the code field autofills from the SMS on both platforms; "Wrong number?" returns to the phone step. Onboarding, the same screen in Mesita and Mesita Mini, is pink to the top with no title bar (MESITA-8098); it shows field errors inline, keeps what was typed when a save fails, and refuses an age under 14 (`MIN_AGE`). The flows are [Sign-in](../sign-in/README.md).

## The gate screens

- **Update.** Downloading; download failed (Try again and the store button); nothing to download, or still refused after updating (the store button, never a loop). Before a store release exists the button opens TestFlight or the Android builds page.
- **Starting.** If the device's storage has not answered in 5 seconds, the app opens on sign-in, reports `storage_slow`, and adopts the session if it arrives late.

## The pay screens, where signal is worst

| Screen | State | What the guest sees |
| --- | --- | --- |
| `pay/code` | Waiting | The QR, large, on white; the screen stays awake until the bill is paid |
| `pay/code` | No signal, code already minted | The same code until it expires: it was minted online, and the waiter's scan needs the waiter's signal |
| `pay/code` | No signal, nothing minted | Try again, where the QR goes |
| `pay/code` | Expired | A new code, minted at once when online |
| `pay/code` | Bill arrives | The bill opens on the same screen with a haptic; there is no separate bill route |
| `pay/code` | Waiting for the waiter | "You paid" and the amount, or "Your waiter is fixing it"; it re-reads while open, follows the bill's Realtime topic and re-reads on return to the front |
| `pay/code` | No signal on a sent bill | "Reconnecting…" in place of the total, which may be old, and no Pay button |
| `pay/code` | Paid | "Paid" until the guest taps Done; Share receipt shares it as text |

The receipt shows its date and time in the phone's own time zone, because `consumer-payment-get` sends no place time zone. Every status and the Paid/Refunded lines come from the catalog, never the raw server word. What Pay Bill is and how the handshake works is [Pay bill](../pay-bill/README.md).

## Mesita Mini's own screens

| Screen | State | What the guest sees |
| --- | --- | --- |
| Wallet | No connection, nothing read yet | Mini's header, then No connection and Try again; never an empty wallet, which would read as lost money |
| Wallet | No connection, cards read before | The cards, under "Couldn't refresh. Last updated" and the time |
| Pay Bill, Buy Credits and Send Gift lists | The same two | The page's header with Back, then the same |
| Add this card | The wallet could not be read | The header with Back, then what failed and Try again |
| Add this card | Tapped with no connection | No connection and Try again, which adds the card |
| Add this card | Refused | The place's name and why: not a restaurant's card, no card yet, or the profile is missing a name or birth year, with Open my profile |
| A place's card | The place's read failed | The card with no address, and Buy Credits with no bonus line |

## Small behaviours worth knowing

- **Reserve waits for the hours.** Until the place's hours are read, the date and time step shows a spinner and its button says Checking…: it never offers a time from no hours, nor says No times left too early (MESITA-7143).
- **Social paging.** Both feeds (Home › Social and a place's Social tab) page with one cursor (`shared/src/lib/activity-paging.ts`): `before` (the server's `next`) and `shown` (events already held). A signed-out visitor is paged by `shown` alone.
- **Pay's rows.** The pending ticket row is a button whose label reads the place, the state and the amount.
- **Add a place** waits 250 ms before looking a name up and drops answers older than the latest; its place page draws grey shapes while Google answers, and still sells when Google does not.
- **The menu viewer** lays the image out at zoom size inside scroll views in both directions, so a zoomed menu pans on both platforms.
- **Contact links** open https only, and each service row opens only its own domain or a subdomain. The phone row opens `tel:` with digits only.
- **Reservations**, on Me › Reservations and on a reservation's page, read a live clock (`useNow`) that updates on focus, on return to the front and every 60 s. A failed action shows as a danger alert.
- **Keep in your calendar** shows an error when a calendar fails to open, marks a calendar added only after it opened, and shows a danger line with Try again when its first read fails.
- **A place's sheets** (Off and More) have a scrim behind the card, so tapping the card does not close them.

## How the phone says something failed

- **Outbound links** go through one helper, `openExternal(url)` in `shared/src/lib/open-external.ts`; lint refuses a direct `Linking.openURL`. It alerts when nothing on the phone can open the link, naming the address when it is a mail link, and returns whether it opened. Three files are exempt, because each handles its own failure: Keep in your calendar (its danger line), Update (the store's https page) and `lib/other-app.ts` (the web page).
- **Delete account** shows, before the guest confirms, the credits held at each place (one line per currency, never added across currencies) and the server's statement of what happens to them. It is busy while the request runs; a refusal shows "Your account wasn't deleted" with the server's message, or "No connection." offline. A guest Mesita still has to pay for locked credit is asked once more, with the amount, before the account closes.
- **Instagram.** Tapping the code copies it. "Send my code" marks the code sent only after the link opens. Remove is busy while it runs.
- **Phone number.** After a right code, a failed profile re-read says so and offers Try again. The dial code starts at the saved number's country.
- **Payment methods.** White, two boxes of rows (MESITA-7139): saved cards with Add card last, then Apple Pay and Google Pay, always both; the one this phone cannot use says why. A card row holds two sibling controls, its radio and Remove, so a screen reader reaches each. Add card needs the live publishable Stripe key: without it the server answers `payments_unavailable` and a small window shows only that line and Retry.
- **Add card.** Stripe's own card sheet in Mesita's font and colours, over the page that asked, which stays in view behind it (`/add-card`, a transparent modal, MESITA-7181). It takes the number, scans a card, says what is wrong and runs the bank check; Save card or the X returns to that page. No wallet, Link or postal code on it, and never Stripe Checkout, which would leave the app.
- **Plan.** The perk line reads the server's `cap`, never fixed numbers.
- **Tickets** follows a new `?tab` link while open; a missing visit or saved card shows an empty state with the way back.
- Block, Report and the Social feed: [Social](../social/README.md).

## Testing the states without production

Jest smoke-renders Home, Me, Referrals, Update, sign-in, Search and the shared states from props (`test/screens.test.tsx`: it asserts the screen renders, never its layout or copy). In a bundle built with `EXPO_PUBLIC_PAIR_STATES=1` (the `development` and `simulator` profiles; never TestFlight or the store), the link `mesita://gate/update` (or `onboarding`, `open`) forces a gate, so `update` can be screenshotted, and `?pairState=` forces loading, error, empty or long answers ([The builder's loop](dev-loop.md)). The development variant's scheme is `mesita-dev`. Every other bundle ignores both.

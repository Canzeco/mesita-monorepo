# 9.2 Screen states

The states every phone screen draws, and how it says something failed. The rest of the design system is [9. Design system](mobile-app-design-system.md).

## States every screen has

| State | What the guest sees | Owner |
| --- | --- | --- |
| First load | A skeleton of the screen; never a full-screen spinner. A spinner lives only inside a pressed button | `Skeleton` |
| Empty | Like Liked (MESITA-6344): icon square, title, one line, one action at most, on white | `EmptyState` |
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
| `pay/code` | Bill arrives | The bill opens on the same screen, with a haptic; there is no separate bill route (`(tabs)/pay/` holds index, code, receipt and gift) |
| `pay/code` | Waiting on either side | Who has confirmed and who has not; it re-reads while open, follows the bill's Realtime topic (`useLiveBill`) and re-reads at once when the app returns to the front |
| `pay/code` | Paid | The receipt (`pay/receipt`) |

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

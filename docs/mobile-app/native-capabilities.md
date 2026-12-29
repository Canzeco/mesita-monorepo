# Native capabilities

What the app asks of the phone, and where. Every permission is asked at the moment of use, never at launch, and the app works when one is refused. The system's prompts follow the phone's language: English in `shared/app-config.js`, Spanish in `apps/mobile/consumer/locales/`.

| Capability | Feature | How it is used |
| --- | --- | --- |
| Location | `discovery` | While in use only; asked on the Current location tap; without it the guest picks a city |
| Map | `discovery` | A Google map on both platforms; Search's pins come from `consumer-places-list`, asked for by the visible region |
| Payments | `pay`, `wallet`, `settings` | Stripe's native SDK with the `client_secret` the functions return: add a card, the bank's check (3-D Secure), Apple Pay and Google Pay. The guest plan, Premier's Upgrade and a paid Add a place open Stripe Checkout in the in-app browser instead ([What the stores let the phone app sell](store-rules.md)) |
| Camera | `wallet`, `settings`, `identity` | A restaurant's QR on Scan (`expo-camera`; a refusal offers Settings), Stripe's card scanner and the profile photo |
| QR | `pay` | The guest shows a code and the screen stays awake. The waiter scans it. The guest scans one thing: a restaurant's QR, to add its card |
| Photos | `identity`, `business` | The profile photo; a place's photos on the Business side, resized before upload |
| Push | `notifications` | The device token is saved by `consumer-push-register` and dropped by `consumer-push-unregister`; Admin › Notifications picks which events push. A token follows the account: it is unbound on sign-out, so the next person on that phone gets nothing of the last one's. No amount shows on a locked screen ([Notifications](../notifications/README.md)) |
| Calendar | `reservations` | Calendar links (Google, Apple, Outlook) opened in the calendar app; no calendar permission |
| Links | root | The scheme `mesita://` (`mesita-dev://` for the development client) and, on Android only for now, app links on `mesita.ai` for a place, a gift, a ticket and Me › Referrals ([Routing](routing.md)) |
| Haptics | `components` | Confirmations, refusals and chips, inside `Button` and the money screens |
| Clipboard | `settings` | Copying the Instagram code |
| Files and share sheet | `business` | Monitor's Export writes the CSV to the cache (`expo-file-system`) and opens the share sheet (`expo-sharing`); the button is drawn only when both native modules are in the build |

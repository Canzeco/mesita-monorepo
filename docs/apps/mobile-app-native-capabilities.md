# 10. Native capabilities

| Capability | Where | Notes |
| --- | --- | --- |
| Location | `discovery` | While in use only; asked on the Current location tap, never at launch; the app works without it (pick a city) |
| Map | `discovery`, `pay` | Google map on both platforms; Search's pins come from `consumer-places-list`, asked for by the visible region |
| Payments | `pay`, `wallet`, `settings` | Stripe's native SDK with the `client_secret` the functions return: add a card, the bank's check, Apple Pay and Google Pay. The guest plan, Premier's Upgrade and a paid Add a place open Stripe Checkout in the in-app browser ([12. What the stores let the phone app sell](mobile-app-store-rules.md)) |
| QR | `pay` | The guest shows a code; the screen stays awake. The guest scans nothing |
| Photo | `identity`, `business` | Profile photo from the camera or the library; a place's photos on the Business side |
| Push | `notifications` | The device token is saved by `consumer-push-register` and dropped by `consumer-push-unregister`; Admin › Notifications picks which events push. A token follows the account: it is unbound on sign-out, so the next guest on that phone gets nothing of the last one's. No amount is shown on a locked screen |
| Calendar | `reservations` | The guest's calendar links (Google, Apple, Outlook), opened in the calendar app; no calendar permission |
| Links | root | Scheme `mesita://` and universal links on `mesita.ai` for a place, a ticket and Me › Referrals ([6. Routing](mobile-app-routing.md) rule 9); `web-landing` serves the association files from env |
| Haptics | `components` | On confirmations and errors, inside `Button` and the money screens |
| Files and share sheet | `features/business` | Monitor's Export writes the CSV to the cache (`expo-file-system`) and opens the system share sheet (`expo-sharing`); the button is drawn only when both native modules are in the build |

# 10. Native capabilities

| Capability | Where | Notes |
| --- | --- | --- |
| Location | `discovery` | While in use only; the app works without it (pick a location by hand) |
| Map | `discovery` | Google map on both platforms; pins from `consumer-places-list`, asked for by the visible region and capped or clustered. If the map will not build beside Stripe on iPhone, Search ships there as a list until it does: the map is not part of goal 0 |
| Payments | `offers`, `wallet`, `pay` | PaymentSheet with the `client_secret` the functions already return; Apple Pay and Google Pay. The guest Plan is not sold in the app in version 1 (it is a digital plan; Apple would want its own billing) |
| QR | `pay` | The guest shows a code; the screen raises brightness and stays awake. The guest scans nothing in version 1, so no camera permission |
| Photo | `identity` | Profile photo from the library |
| Push | `notifications` | The device token is saved by `consumer-push-register` and dropped by `consumer-push-unregister`; Admin › Notifications picks which events push. A token follows the account: it is unbound on sign-out, so the next guest on that phone gets nothing of the last one's. No amount is shown on a locked screen |
| Calendar | `reservations` | Add to the system calendar |
| Links | root | Scheme `mesita://` and universal links on `mesita.ai` for a place, a ticket and Me › Referrals (MESITA-6557, [6. Routing](mobile-app-routing.md) rule 9); `web-landing` serves the association files from env |
| Haptics | `components` | On confirmations and errors, inside `Button` and the money screens |
| Files and share sheet | `features/business` | Monitor's Export writes the CSV to the cache (`expo-file-system`) and opens the system share sheet (`expo-sharing`); the button is drawn only when both native modules are in the build |

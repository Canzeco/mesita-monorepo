# Mesita on the web: app.mesita.ai

**The guest app also runs in a browser, at app.mesita.ai, built from the phone app's own code** (Pato, 2026-12-29, MESITA-8138: "build the app there on web completely functional"). It is not a second app: `apps/mobile/consumer` exports the same routes and screens for the web, so a change to a screen reaches the phone and the browser together. Mesita Business has no web build; its website is `apps/web-business`.

## The two products

Pato, 2026-12-29: "Consumers only on web. Consumers Mini only on mobile. The idea is that we are going to later convert Mini into big."

| | Where | What it holds |
| --- | --- | --- |
| **Consumers** | app.mesita.ai | The whole app, Discovery in the bar: Home · Search · Pay · Me |
| **Consumers Mini** | The phone app | The prepay app: Wallet · Buy · Pay · Me, Discovery inside Me ([Mobile Discovery](mobile-discovery.md)) |

One switch decides it, `discoveryInBar` in `shared/src/lib/app-features.ts`: on in a browser, off on a phone. Turning Mini into the big app is that switch.

mesita.ai (`apps/web-landing`) stays the public site with no sign-in ([Guest web](../guest-web/README.md)).

## How it is built

- `pnpm export:web` in `apps/mobile` runs Expo's web export of `consumer/` into `consumer/dist-web`: one page (`index.html`) that the router drives, plus its scripts, fonts and images. CI runs it in the `mobile` check.
- Only that command sets `MESITA_WEB=1`, which is what adds the web platform in `shared/app-config.js`. A phone build never sees it, so the app config and the **fingerprint** that pairs an update to a build do not move. The command lives in `apps/mobile/package.json`, not in `consumer/package.json`: a script there is part of the fingerprint.
- The web packages (`react-native-web`, `react-dom`, `@expo/metro-runtime`, `expo-asset`) are `consumer/`'s alone.

## A browser's twin of a phone file

A file the browser cannot run has a twin beside it, `x.web.ts` next to `x.ts`; the web build takes the twin, the phone build the base. Screens never know. `lint/check-exports.mjs` reads a twin for what it imports and never reports its exports.

| Base | The phone's | The browser's twin |
| --- | --- | --- |
| `lib/storage.ts` | SQLite, sealed with a Keychain key | The page's `localStorage`, for the session too |
| `lib/stripe-sdk.ts` | `@stripe/stripe-react-native` | The same names; cards do not pay on the web yet |
| `lib/maps.ts` | `react-native-maps` | The map's box, empty for now |
| `lib/webview.ts` | `react-native-webview` | A frame |
| `lib/fonts.ts` | Nothing: fonts are built into the app | Declares Inter and Outfit as font faces |
| `components/use-keyboard-height.ts` | The keyboard's height | 0: a browser moves the page itself |

Every file imports Stripe, the map and the web view from those `lib/` files, never from the package.

A browser's types are not in the phone's TypeScript (`lib: ["ESNext"]`), so a twin names the one browser global it uses.

## What differs in a browser

- **The contract header.** `lib/edge.ts` leaves `x-mesita-contract` off on the web: the functions' CORS answer does not allow it, a call without it is never refused for its version, and the web is always the newest build.
- **The session** is in `localStorage` at app.mesita.ai, its own address, shared with no other Mesita site.

## Not built yet

Each is its own issue under MESITA-8138:

- Paying with a card (Stripe.js for the card sheet, the bank check and the saved card), so Buy works. Until then the web shows the screens and cannot charge.
- The map in Search, a place and Pay's place picker.
- Google sign-in in a browser (its return address in Supabase Auth); the phone code works as on the phone. Apple sign-in stays the phone's.
- The questions `Alert.alert` asks: react-native-web draws none.
- A phone-wide frame on a wide screen: the app is drawn for a portrait phone.
- Notifications and in-app updates have no meaning in a browser and stay off.

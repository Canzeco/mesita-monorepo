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
- **Deploy:** the Vercel project `mesita-web-consumer`, from `apps/mobile` (`vercel.json`), builds `main` when `apps/mobile` changes and serves the export; every address that is not a file answers the one page. No other site may frame it.
- The web packages (`react-native-web`, `react-dom`, `@expo/metro-runtime`, `expo-asset`) are `consumer/`'s alone.

## A browser's twin of a phone file

A file the browser cannot run has a twin beside it, `x.web.ts` next to `x.ts`; the web build takes the twin, the phone build the base. Screens never know. The two share one ending: Metro tries `x.ts` before `x.web.tsx`, so a twin of another ending is never used, and the check refuses it. `lint/check-exports.mjs` reads a twin for what it imports and never reports its exports.

| Base | The phone's | The browser's twin |
| --- | --- | --- |
| `lib/storage.ts` | SQLite, sealed with a Keychain key | The page's `localStorage`, for the session too |
| `lib/stripe-sdk.ts` | `@stripe/stripe-react-native` | The same names over Stripe.js, loaded from Stripe the first time a payment needs it |
| `lib/maps.tsx` | `react-native-maps` | Google's own map script, Mesita's pins laid over it |
| `lib/provider-page.ts` | The system's browser sheet | The page goes to Google and comes back |
| `lib/webview.tsx` | `react-native-webview` | A frame |
| `lib/browser.ts` | Nothing: the phone has all three | Before the first screen: the fonts, the box `Alert.alert` asks in, and Share copying its words where a browser has no share sheet |
| `components/use-keyboard-height.ts` | The keyboard's height | 0: a browser moves the page itself |

Every file imports Stripe, the map and the web view from those `lib/` files, never from the package.

A browser's types are not in the phone's TypeScript (`lib: ["ESNext"]`), so a twin names the one browser global it uses; the few page elements a twin draws itself come from `lib/dom.ts`.

## What differs in a browser

- **The page** is `consumer/public/index.html`. The app is drawn for a portrait phone, so a window wider than 480px shows it in one 480px column on the brand's dark ground, and the app is told the column's width.
- **The contract header.** `lib/edge.ts` leaves `x-mesita-contract` off on the web: the functions' CORS answer does not allow it, a call without it is never refused for its version, and the web is always the newest build.
- **The session** is in `localStorage` at app.mesita.ai, its own address, shared with no other Mesita site.

## The map and Google sign-in

- **The map** (MESITA-8141) is Google's, as on the phone: the same style, pins, names and gestures. Its key is `EXPO_PUBLIC_WEB_GMP_KEY` on `mesita-web-consumer`, a browser key, which Google serves only to the addresses listed on it: `https://app.mesita.ai/*` has to be one. With no key the box stays empty and Search still loads its places.
- **Continue with Google** leaves the page and comes back to `https://app.mesita.ai/auth/callback`, which has to be on Supabase Auth's redirect allow-list; until it is, Google returns the guest to mesita.ai. `/auth/callback` is no screen: the app reads the answer and clears the address before the router sees it.
- **A link opened with no session** is kept through sign-in, by phone or Google, and is where the guest lands.

## Paying with a card

Built in MESITA-8140. The browser pays as the phone does, with a card saved on the guest's account.

- **Add a card** opens Stripe's own fields in Mesita's window. Mesita never sees the number.
- **Buying** sends the same body as the phone plus `browser: true`, and `consumer-voucher-buy` then asks the bank for 3-D Secure on every charge, a Small included: a browser is where a stolen card is easiest to use.
- **The bank's check** opens in Stripe's window, on the place's account for a purchase and on Mesita's for a saved card.
- **No Apple Pay or Google Pay** in a browser yet.

## Not built yet

Each is its own issue under MESITA-8138:

- Apple Pay and Google Pay in a browser. Apple sign-in stays the phone's.
- Notifications and in-app updates have no meaning in a browser and stay off.

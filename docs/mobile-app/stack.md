# Stack

The app uses the tools Expo ships or documents, on Expo SDK 58 with React Native 0.88 and React 19.3. Versions are whatever `pnpm exec expo install` pins for the SDK; nothing is pinned by hand. Each row below is one job, the tool that does it, and why that tool.

| Job | Tool | Why |
| --- | --- | --- |
| Framework | Expo SDK 58, New Architecture, Hermes, React Compiler on | The current SDK and its template defaults |
| Language | TypeScript strict, `@/*` → `shared/src/*` | Template default |
| Routing | Expo Router: file routes in each app's `src/app` (`consumer/`, `business/`), typed routes on | Expo's router; a wrong `href` fails to compile |
| Tab bar | Mesita's own bar (`shared/src/components/tab-bar.tsx`) on Expo Router's JavaScript `Tabs` | Drawn, so it wears Mesita's look |
| Stacks, modals, windows | Expo Router `Stack` on `react-native-screens`: push from the right everywhere, `transparentModal` (the app's `Window`); sheets are the app's own `Sheet` | Native transitions and gestures |
| Who may open a screen | `Stack.Protected` guards with `redirectTo`, in each app's root layout | Expo Router's own auth pattern |
| Native controls | `@expo/ui` pickers; `@react-native-community/datetimepicker` for dates and times | System controls, not drawn ones |
| Words | `i18next` with `react-i18next`; the phone's language from `expo-localization` | Three catalogs: en, es-MX, pt-BR |
| Sign-in | Supabase Auth: phone code, Google, and Apple through `expo-apple-authentication` | |
| Hosted web flows | `expo-web-browser`: Stripe Checkout and other hosted pages in the in-app browser (`lib/open-web-flow.ts`, `lib/web-return.ts`) | Returns to the app with its params |
| Embedded pages | `react-native-webview`, only for PDF and Drive menus, https only | |
| Icons | lucide icons drawn through `react-native-svg` (`Icon`) | The web's icons; `@expo/vector-icons` is deprecated |
| Styling | React Native `StyleSheet` and one typed token file | No Tailwind, NativeWind or CSS-in-JS, no build plugins |
| Fonts | Inter 400, 600 and 700, plus Outfit Bold for the wordmark, embedded by the `expo-font` config plugin | One font family for text |
| Images | `expo-image` | Caching, placeholders, the stored WebP sizes |
| Lists | `@shopify/flash-list` | Expo's documented long-list component |
| Motion, gestures | `react-native-reanimated` 4 with `react-native-worklets`, `react-native-gesture-handler` 3 | Bundled with the template |
| Server data | `@tanstack/react-query` 5 | What Expo's data-fetching guide uses |
| Wire validation | `zod` | One tolerant schema per Edge Function answer ([Data](data.md)) |
| Backend client | `@supabase/supabase-js` for sign-in and the session only; functions are called by `callEdge` with `expo/fetch` | `functions.invoke` hides the status and body of a failure |
| Session storage | The key in `expo-secure-store` (Keychain / Keystore), the value in `expo-sqlite/kv-store`, sealed with native AES-GCM from `expo-crypto` | A money app keeps tokens out of device backups |
| Small device state | `expo-sqlite/kv-store` | Holds only preferences in the clear (the location, "seen" marks); anything personal goes through the sealed store |
| Payments | `@stripe/stripe-react-native`: PaymentSheet, Apple Pay, Google Pay | The money functions already answer with `client_secret`, `publishable_key` and `stripe_account` |
| Map | `react-native-maps` with the Google provider on both platforms | Google's terms keep Google results on a Google map; `expo-maps` draws Apple Maps on iPhone |
| Location | `expo-location`, while in use only | |
| Guest QR | `react-native-qrcode-svg`; `expo-keep-awake` on that screen | |
| Photos | `expo-image-picker`, `expo-image-manipulator` (resize before upload) | |
| Push | `expo-notifications` | |
| Haptics | `expo-haptics` | |
| Files, share sheet | `expo-file-system`, `expo-sharing` (Monitor's Export) | A build without them draws no Export button |
| Updates | `expo-updates` with Expo Update, runtime version by fingerprint | Same-day fixes without a store review |
| Builds | Expo Build and Expo Submit through the `eas` CLI; development builds (`expo-dev-client`), never Expo Go | Apple Pay, maps, push and links need a real build |
| Crash reports | `@sentry/react-native` with its Expo plugin | |
| Lint | ESLint 9 flat config with `eslint-config-expo`, plus the app's own checks in `lint/` | Template default; no formatter is enforced |
| Tests | `jest-expo` for logic; Maestro flows run by Expo Workflows | Expo's documented pair |
| Package manager | pnpm, its own install root in `apps/mobile` | The app imports nothing from outside its folder, so Metro needs no monorepo setup |
| Minimum OS | iOS 16.4, Android 7 | SDK 58's floor |

## Details that matter

**The sealed store.** A value is stored as `g1:` plus base64 of nonce, text and tag (`shared/src/lib/storage.ts`). A changed byte or a lost key reads as null, never as noise. `aes-js` stays only to read values written before GCM (AES-CTR, marked `mesita1:`); the next write of that name seals it with GCM, and a read never rewrites. An app rolled back to JavaScript older than GCM cannot read GCM values, so it signs out every guest who opened the newer one and drops their persisted reads. The persisted query cache uses the same sealed store.

**Stripe.** Stripe starts only through `startStripe` in `shared/src/lib/stripe.ts`, which passes the build's link scheme, so a bank's check page returns to `<scheme>://safepay`. The root layout hands that link to Stripe and the link reader ignores it. iOS needs `expo-build-properties` with `useFrameworks: "dynamic"` (Stripe and Google Maps share one binary). Android needs `shared/plugins/with-stripe-release-lint.js` and `-dontwarn com.stripe.android.pushProvisioning.**` for the shrinker. A saved card pays through the whole of its expiry month, and a purchase uses the first card not expired (`shared/src/lib/card.ts`).

**Left out on purpose:** Redux, Zustand and MobX (React state and TanStack Query cover it), NativeWind, Tamagui, gluestack, React Native Paper, a Realtime library of its own (Supabase Realtime is enough), a GraphQL client, a form library, Storybook.

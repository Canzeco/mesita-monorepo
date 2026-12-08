# 2. Stack

Every row is the tool Expo itself ships or documents. Versions are whatever `npx expo install` pins for SDK 58; nothing is version-pinned by hand.

| Job | Tool | Why this one |
| --- | --- | --- |
| Framework | Expo SDK 58, React Native New Architecture, Hermes, React Compiler on | Current SDK; the template's defaults |
| Embedded pages | `react-native-webview`, for PDF and Drive menus only (MESITA-6293), https only | Expo's supported web view; a native module, so it reaches guests with a store build |
| Language | TypeScript strict, `@/*` → `src/*` | Template default |
| Routing | Expo Router: file-based routes in `src/app`, typed routes on | Expo's router |
| Tab bar | Mesita's own bar, `src/components/tab-bar.tsx`, on Expo Router's JavaScript `Tabs`, copied from the web's `BottomNav.tsx` (MESITA-5102) | Drawn, so it can wear the web's look (Pato, 2026-11-28): Home · Search · Pay · Bookings · Me, signed out Home · Search · Sign |
| Stacks, modals, sheets | Expo Router `Stack` on `react-native-screens`: push, `modal`, `formSheet` with detents | Native transitions, gestures and sheets |
| Who may open a screen | `Stack.Protected` guards with `redirectTo`, in the root layout and in Me's layout | Expo Router's own auth pattern; in SDK 58 a failed guard redirects |
| Native controls | `@expo/ui` (SwiftUI and Jetpack Compose) for pickers, menus, switches, segmented controls, date pickers | System controls instead of drawn ones |
| Icons | The web's lucide icons, drawn as SVG through react-native-svg (`Icon`, section 9) | The same icons as the web; `@expo/vector-icons` is deprecated |
| Styling | React Native `StyleSheet` + one typed token file. No Tailwind, no NativeWind, no CSS-in-JS library | Zero build plugins; the previous app's NativeWind needed a hoisted linker and a Tailwind 3 copy of the web's Tailwind 4 tokens |
| Images | `expo-image` | Caching, placeholders, the stored WebP sizes |
| Lists | `@shopify/flash-list` | The list Expo documents for long feeds |
| Motion, gestures | `react-native-reanimated` 4 with `react-native-worklets`, `react-native-gesture-handler` 3 (hook API) | Bundled with the template |
| Server data | `@tanstack/react-query` 5 | The library Expo's own data-fetching skill uses for native |
| Wire validation | `zod` | One tolerant schema per Edge Function answer (section 7) |
| Backend client | `@supabase/supabase-js` for sign-in and the session only; functions are called by `callEdge` with `expo/fetch` | Clients call Edge Functions, never the database. `functions.invoke` hides the status and the body of a failure, which the web has to dig back out |
| Session storage | Supabase's documented `LargeSecureStore` pattern: the key in `expo-secure-store` (Keychain / Keystore), the encrypted value in `expo-sqlite/kv-store`, sealed with native AES-GCM from `expo-crypto` (the key is imported as a `Uint8Array`: `expo-crypto` refuses the plain array `aes-js` returns, which broke every read and write after the first launch until MESITA-6328) (stored as `g1:` plus base64 of nonce, text and tag; a changed value or a lost key reads as null). `aes-js` stays only to read values written before GCM (AES-CTR); the next write of each one stores it as GCM, and reads never rewrite. The previous bundle cannot read GCM values, so rolling an OTA update back past this change signs out every guest who opened the newer one and drops their persisted query cache. The persisted reads use the same encrypted store | Expo's Supabase guide stores the session in plain SQLite (`expo-sqlite/localStorage`), which device backups copy; Expo's auth guide says tokens belong in SecureStore. This is a money app, so the secure one |
| Small device state | `expo-sqlite/kv-store` | Expo's key-value store. In the clear it holds only preferences (the chosen location, "seen" marks); anything personal goes through the encrypted store |
| Payments | `@stripe/stripe-react-native`: PaymentSheet, Apple Pay, Google Pay. Its config plugin, plus `expo-build-properties` with `useFrameworks: "dynamic"` on iOS. It adds a card (Me › Payment methods), runs a purchase's bank check (3-D Secure) and shows the Apple Pay / Google Pay sheet. Stripe starts only through `startStripe` in `src/lib/stripe.ts`, which passes the build's link scheme, so a bank page returns to the app at `&lt;scheme&gt;://safepay`; the root layout hands that link to Stripe and the link reader ignores it (MESITA-5992). A saved card pays through the whole of its expiry month, and a purchase uses the first card not expired, the web's rule, both in `src/lib/card.ts`. It built with Google Maps in one iPhone simulator binary on 2026-11-24. Android needs two rules until Expo pins a newer Stripe: `plugins/with-stripe-release-lint.js` (release lint asked for a private Google library) and `-dontwarn com.stripe.android.pushProvisioning.**` for the shrinker | The money Edge Functions already answer with `client_secret`, `publishable_key` and `stripe_account` |
| Map | `react-native-maps` with the Google provider on both platforms | Search shows Google place results, and Google's terms do not allow them on a non-Google map. `expo-maps` (stable in SDK 58) draws Apple Maps on iPhone and needs iOS 17, so it is out |
| Location | `expo-location`, while-in-use only |  |
| Guest QR | `react-native-qrcode-svg` on `react-native-svg`; `expo-brightness`, `expo-keep-awake` on that screen |  |
| Photos | `expo-image-picker` (profile photo) |  |
| Calendar | `expo-calendar` (add a reservation) |  |
| Push | `expo-notifications` |  |
| Haptics | `expo-haptics` |  |
| Files, share sheet | `expo-file-system`, `expo-sharing` (Monitor's Export, MESITA-6360) | Native: a build made before them draws no Export button, never crashes; phones get it with the next native build (MESITA-6409). No `expo-sharing` config plugin: it only adds the share-into-the-app extension |
| Fonts | Inter through the `expo-font` config plugin (embedded at build time) | Pato: one font family, Inter |
| Updates | `expo-updates` with Expo Update (the service named EAS Update until 2026), runtime version by fingerprint | Same-day fixes without a store review |
| Builds | Expo Build and Expo Submit through the `eas` CLI, development builds (`expo-dev-client`). Never Expo Go | Apple Pay, maps, push and links do not run in Expo Go |
| Crash reports | `@sentry/react-native` with its Expo plugin | Pinned by SDK 58; the account exists. Expo Observe's own crash reporting is still in preview |
| Lint, format | `expo lint` (ESLint 9 flat config; `eslint-plugin-react` 7.37 crashes on ESLint 10) + Prettier (installed, not enforced) | Template default |
| Tests | `jest-expo` for logic; Maestro flows for sign-in and pay, run by Expo Workflows | Expo's documented pair |
| Package manager | pnpm, own install root in `apps/mobile`, pnpm's default isolated linker | Repo law: no root workspace. The app imports nothing from outside its folder, so Metro needs no monorepo setup |
| Minimum OS | iOS 16.4, Android 7 (SDK 58's floor) |  |

Left out on purpose: Redux, Zustand, MobX (React state + TanStack Query cover it), NativeWind, Tamagui, gluestack, React Native Paper, `@rn-primitives`, an i18n library, a Realtime library of its own (the guest's topic is Supabase Realtime, under 7. Data), a GraphQL client, a form library, Storybook.

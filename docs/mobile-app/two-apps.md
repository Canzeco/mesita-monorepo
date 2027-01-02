# The phone apps: Mesita, Mesita Wallet and Mesita Business

`apps/mobile` is three store apps. **Mesita** and **Mesita Wallet** are the guest's; **Mesita Business** is a place's. They sit beside one website for guests, Mesita Guide (Pato, 2026-12-30, MESITA-8153):

| Product | What it is | Where |
| --- | --- | --- |
| **Mesita Guide** | Only the guide | The web, mesita.ai ([Guest web](../guest-web/README.md)) |
| **Mesita** | Guide and wallet | The phone, `consumer/`; the same app runs in a browser at app.mesita.ai ([web](web.md)) |
| **Mesita Wallet** | Only the wallet | The phone, `wallet/`; no web build |
| **Mesita Business** | For places | The web, business.mesita.ai |

**Mesita Wallet**: "Save your favorite Mesita Partners and get a prepaid card for each one." It is where a guest keeps their favourite spots as prepaid cards ([The Wallet, Buy and Pay tabs](wallet-buy-pay.md)). It is a product of its own and stays one; it is not a step on the way to Mesita, and it advertises no other app. A guest who comes to trust it finds Mesita easier to download later. It shows no Discovery ([Mobile Discovery](mobile-discovery.md)).

**A guest has one account.** Cards, credits, bonuses, gifts, tickets, reservations and saved payment cards are the same in both guest apps, since both ask the same functions.

**The phone app of Mesita Business is paused** (Pato, 2026-12-29, MESITA-8132): it is the website's twin, neither built nor released until he says so ([paused](business-app-later.md)). It draws no screen of the guest's apps; what it shows, page by page, is [The Business side](business-side.md).

## Four folders, one install

`apps/mobile` is a pnpm workspace (Pato, 2026-12-15, MESITA-6935: "make the app split"), one lockfile and one hoisted `node_modules`, so every app runs the same React Native and the same native modules:

- `consumer/` is Mesita: its `package.json`, `app.config.ts`, `eas.json`, Expo Workflows (`.eas/`), Maestro flows, icon, permission strings (`locales/`) and route tree (`src/app`).
- `wallet/` is Mesita Wallet: the same files, its own, and nothing else. A route there renders a screen of `shared/`; nothing under `wallet/` draws one.
- `business/` is Mesita Business: its `package.json`, `app.config.ts`, `eas.json`, icon, route tree (`src/app`), the Business feature (`src/features/business`) and the Business console's words (`src/generated/business`).
- **`shared/` is the shared folder** (Pato, 2026-12-30, MESITA-8174: the wallet is "exactamente el mismo"): Mesita's Wallet and Me tabs and Mesita Wallet's draw the same files, `my-wallet-screen.tsx` and `me-screen.tsx`. A page both apps have is written once, there; what differs is a prop its route passes or a switch in `app-features.ts`. A route both apps have with the same body is written once too, in `shared/src/routes/` under the same path; each app's file under `src/app` is one line that names it (`export { default, ErrorBoundary } from "@/routes/…"`), since Expo Router reads the tree from the files (MESITA-8069). The startup (`_layout.tsx` at the root), the tab bar and `+native-intent.tsx` stay each app's own.
- `shared/` is what all import, not a package of its own: `src/` (every other feature, components, lib, theme, generated), `assets/` (fonts, splash, icons, pictures), `plugins/`, and `app-config.js`, the Expo config each `app.config.ts` calls with what is their own.
- The workspace root holds the tooling all share: lint, the scripts, jest's tests across the app (`test/`), and the commands (`pnpm check` runs every app).

`@/` is `shared/src` in every app; in Mesita Business, `@/features/business` and `@/generated/business` are its own folder (each app's `tsconfig.json`). `APP_VARIANT` picks development, preview or production inside each app.

| | Mesita | Mesita Wallet | Mesita Business |
| --- | --- | --- | --- |
| Name | Mesita (Mesita Dev for the development client) | Mesita Wallet (Mesita Wallet Dev) | Mesita Business (Mesita Business Dev) |
| Bundle id, package | `com.mesita.consumer` (`.dev`) | `com.mesita.mini` (`.dev`) | `com.mesita.business` (`.dev`) |
| Scheme | `mesita`, `mesita-dev` | `mesita-wallet`, `mesita-wallet-dev` | `mesita-business`, `mesita-business-dev` |
| EAS project | `mesita-mobile-consumer` | `mesita-mini` | `mesita-business` |
| Icon: the white table mark on | pink `#fb2b7b` | ink `#1a0708` | the console's wine `#940543` |
| Sign in | Apple, Google, phone | the same | Google or an email code |
| Its https links | `mesita.ai` (Android only for now) | `mesita.ai/w/` | none |

The route tree of each is `<folder>/src/app`, and each `eas.json` has the four profiles `development` · `simulator` · `preview` · `production`. [How the icons are drawn](../brand/system.md#the-app-icons).

**Mesita Wallet's ids say `mini`.** Its Expo project and its App Store record were made under an earlier name, and a bundle id can never be renamed. No guest sees either one; everything a person reads says Mesita Wallet.

Each app's expo-router root is its own route tree, so a bundle carries only its own screens and the features they import. `features/business` lives in `business/`, so no guest bundle can reach it; lint refuses an import of it from a guest app's routes, and an import of any app's routes from `shared/`. Mesita Business keeps the English permission strings and drops Sign in with Apple and app links.

## Mesita Wallet

- **What an app has** is one table, `shared/src/lib/app-features.ts`: `bids` (off in Mesita since MESITA-8235, [Bids](../bids/launching-bids.md)), `bidTickets` (past bids' tickets) and `discovery`, the last two on in Mesita, and all three off in Mesita Wallet. A shared screen that differs asks a switch, never the app's name.
- **No bids.** No bid button, live bid, bid ticket or Bids filter.
- **Only the guest's own places** ([the rule](../functions/my-places.md)). Buy Credits, Reserve and Pay Bill open for one of them and go back to the Wallet for any other (`OwnPlaceOnly`). It is a convenience, not a lock: the server decides every call.
- **Me** has six cells (`WALLET_TILES`): Profile · Instagram · Method, then Notifications · Reservations · Settings ([Me](../consumers/me.md)).
- **Links** (`readWalletLink` in `features/auth/links.ts`): `mesita.ai/w/<place id>`, the address of a place's printed QR (`rewards.mesita.ai/<place id>` on older paper), opens Add this card, where a tap adds it; a gift opens its claim; an address the app has opens itself; anything else opens the Wallet. Never a browser, a store or another app. mesita.ai names this app in [its association files](../guest-web/links.md#the-apps-association-files), so once a signed build is installed the printed QR opens it; the older paper opens the web outside the app's own Scan.
- **Its own words** are one small catalog, `shared/src/lib/i18n/locales/wallet/`: the sentences that name the app, by the same keys as the catalogs, written over them when the app starts (`lib/i18n/own-words.ts`). They are edited in Admin › Translation › Wallet ([the backend's texts](../languages/backend-texts.md)); a change to Mesita's own text of those keys never reaches this app. A sentence that names who pays or who sells the credits keeps Mesita's name.
- **The server knows it** by `x-mesita-app: wallet`: its own update minimum (`MOBILE_MIN_CONTRACT_WALLET`, so raising Mesita's never closes it), its own push rule ([Notifications and push](../notifications/notifications-and-push.md#mesita-wallet)) and its own Stripe return.

## Mesita Business

- **Signed out** it is one screen, Sign in (`features/business/screens/sign-in-screen.tsx`): the wine band, then Sign in with Google (`signInAsBusiness`), "or", the email that gets an 8-digit code and then the code (`sendBusinessEmailCode`, `verifyBusinessEmailCode`; the web's words, MESITA-7582), and a quiet line that opens Mesita for a guest who opened the wrong app.
- **Signed in** it is the Business frame at `/business`, the web console's twin ([The Business side](business-side.md)). An account signed in some other way (Apple, phone) meets the Google door there.
- Its own root screens, each in one group of `BUSINESS_ROUTE_GROUPS` (`features/auth/routes.ts`, [who may open what](route-access.md)): `index` (a redirect), `sign-in`, `business/`, `delete-account` (the guest app's Delete account screen: one account, closed in any app), `update`, and `kit` in development and simulator builds.
- **Account** has Open Mesita (the guest app, else mesita.ai) and Delete account, which both stores ask of an app you can sign up in.
- **Links:** `mesita-business://business/...` and a business.mesita.ai page by its web name open that page (`readBusinessLink` in `features/auth/links.ts`); a mesita.ai page opens in the browser.
- **Push:** it registers this install for any signed-in account, a finished guest profile or not, so a team's bid push reaches a place's owner. A tapped bid push opens Bids on that bid, here; a guest's push tapped here opens Mesita, else mesita.ai (`tapOpens` in `features/notifications/push.ts`).

## Between them

`shared/src/lib/other-app.ts`: from Mesita a Business link opens the page on business.mesita.ai in the in-app browser, installed or not, until Mesita Business [opens to places](business-app-later.md#what-opening-it-takes). From Mesita Business a guest's page opens in Mesita by its scheme (`extra.otherScheme`, the same variant's), else on the web. Mesita Wallet opens no other app.

- Mesita's **Business** tile on Me, **Claim this business** on a place and Upgrade's claim, a **Premier** notice and a team's **bid push** open business.mesita.ai.
- Mesita's sign-in has no Business line. A business.mesita.ai link opens in Mesita's browser.
- Business's Profile **Preview** opens the place in Mesita, else on mesita.ai.
- **Each app registers for push as itself** (`app`, MESITA-6834): team pushes reach Mesita Business, guest notices reach Mesita, and Mesita Wallet hears only of the guest's own places ([Notifications and push](../notifications/notifications-and-push.md)).
- A Stripe return comes back through `landing.mesita.ai/app/return?to=…&app=<x>`, where `<x>` is the build's scheme after `mesita-` (`dev`, `wallet`, `wallet-dev`, `business`, `business-dev`), so each app gets its own return (`webReturnUrl`, and `apps/web-landing` `src/lib/app-return.ts`).

## Checks

`pnpm check`, from `apps/mobile`, is CI for every app. `pnpm typecheck` types each file against its own app's routes (`scripts/typecheck.mjs`): in `consumer/`, Mesita's tree for its routes, `shared/` and `test/`; in `wallet/` and `business/`, each one's own tree. The routes of `shared/src/routes/` are held to both guest trees, so one that opens a page Mesita Wallet lacks fails there. `pnpm export` exports each app's bundle into its `dist/`. `pnpm install-check` runs `expo install --check` in each app. `lint/check-top-band.mjs` holds every tree. `pnpm start`, `pnpm start:wallet` and `pnpm start:business` start each app's development server.

## Still to do outside the repo

**Mesita Wallet** has its EAS project (its id in `wallet/app.config.ts`), the Maps key in its EAS `preview` environment, its App Store Connect record (its id in `wallet/eas.json`) and Apple's push key. Pato's, before it can be sold or tested:

- the App Store Connect record's name and text say Mesita Wallet, and its Play listing exists;
- a build, asked for by him;
- `mesita-wallet://**` and `mesita-wallet-dev://**` in the Supabase Auth redirect allow-list, for Google, and `com.mesita.mini` and `com.mesita.mini.dev` among Supabase's Apple client ids, for Apple;
- the Maps key, the Sentry DSN and the Apple Pay merchant id in its EAS `production` environment, and an Apple Pay certificate for that merchant id in Stripe;
- Google's push credentials, then the `wallet_push` flag;
- `ANDROID_WALLET_CERT_SHA256` on mesita.ai's Vercel project, the fingerprint of its Android signing key, so a printed QR opens the app on Android.

**Mesita Business** has its EAS project (`@canzeco/mesita-business`) and its App Store Connect record (its id in `business/eas.json`); its first builds went to TestFlight on 2026-12-16. Its EAS `preview` environment has the Maps key; `production` still needs the Maps key and the Sentry DSN, and a production build stops without them (`shared/app-config.js`). The Play listing, the store text, and `mesita-business://**` and `mesita-business-dev://**` in the redirect allow-list are Pato's.

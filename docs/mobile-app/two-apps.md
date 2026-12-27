# The phone apps: Mesita, Mesita Mini and Mesita Business

`apps/mobile` is three store apps. **Mesita** and **Mesita Mini** are the guest's; **Mesita Business** is a place's. Mini is Mesita with only the guest's own places, and comes first as the go-to-market (Pato, 2026-12-26, MESITA-8031): [Mesita Mini](../future/mesita-mini.md) says why, [below](#mesita-mini) says how it is built. Mesita and Mesita Business are two apps since 2026-12-13 (Pato, MESITA-6832: "we are going to have two apps"). **Mesita Business is in the MVP** (Pato, 2026-12-21, MESITA-7577: "return business app"): Mesita Business is the website's twin, [catching up with it](business-app-later.md) before it opens to places. All three share one account, one backend and every line of shared code. Mini draws Mesita's own screens; Mesita Business shares no screen with either. What Mesita Business shows, page by page, is [The Business side](business-side.md).

## Four folders, one install

`apps/mobile` is a pnpm workspace (Pato, 2026-12-15, MESITA-6935: "make the app split"), one lockfile and one hoisted `node_modules`, so every app runs the same React Native and the same native modules:

- `consumer/` is Mesita: its `package.json`, `app.config.ts`, `eas.json`, Expo Workflows (`.eas/`), Maestro flows, icon, permission strings (`locales/`) and route tree (`src/app`).
- `business/` is Mesita Business: its `package.json`, `app.config.ts`, `eas.json`, icon, route tree (`src/app`), the Business feature (`src/features/business`) and the Business console's words (`src/generated/business`).
- `mini/` is Mesita Mini: its `package.json`, `app.config.ts`, `eas.json`, icon, permission strings and route tree (`src/app`). It has no feature of its own: every screen it draws is in `shared/`.
- `shared/` is what all import, not a package of its own: `src/` (every other feature, components, lib, theme, generated), `assets/` (fonts, splash, icons, pictures), `plugins/`, and `app-config.js`, the Expo config each `app.config.ts` calls with what is their own.
- The workspace root holds the tooling all share: lint, the scripts, jest's tests across the app (`test/`), and the commands (`pnpm check` runs every app).

`@/` is `shared/src` in every app; in Mesita Business, `@/features/business` and `@/generated/business` are its own folder (each app's `tsconfig.json`). `APP_VARIANT` picks development, preview or production inside each app.

| | Mesita | Mesita Business | Mesita Mini |
| --- | --- | --- | --- |
| Name | Mesita (Mesita Dev for the development client) | Mesita Business (Mesita Business Dev) | Mesita Mini (Mesita Mini Dev) |
| Bundle id, package | `com.mesita.consumer` (`.dev`) | `com.mesita.business` (`.dev`) | `com.mesita.mini` (`.dev`) |
| Scheme | `mesita`, `mesita-dev` | `mesita-business`, `mesita-business-dev` | `mesita-mini`, `mesita-mini-dev` |
| Folder | `consumer/` | `business/` | `mini/` |
| Route tree | `consumer/src/app` | `business/src/app` | `mini/src/app` |
| EAS project | `mesita-mobile-consumer` | `mesita-business` | `mesita-mini`, not made yet: a local build runs, an EAS build stops |
| EAS profiles | `development` · `simulator` · `preview` · `production` (`consumer/eas.json`) | the same four (`business/eas.json`) | the same four (`mini/eas.json`) |
| Icon | the white table mark on pink `#fb2b7b` | the white table mark on the console's wine `#940543` ([how they are drawn](../brand/system.md#the-app-icons)) | the white table mark on ink `#190607` |
| Sign in | Apple, Google, phone | Google or an email code | as Mesita |
| Its https links | `mesita.ai` (Android only for now) | none | `rewards.mesita.ai`, declared on both; the site serves no association files yet |

Each app's expo-router root is its own route tree, so a bundle carries only its own screens and the features they import. `features/business` lives in `business/`, so no guest bundle can reach it; lint refuses an import of it from a guest app's routes, and an import of any app's routes from `shared/`. Mesita Business keeps the English permission strings and drops Sign in with Apple and app links. Which https links open which app is one row an app (`links` in `shared/app-config.js`): mesita.ai for Mesita, rewards.mesita.ai for Mini, none for Mesita Business.

## Mesita Mini

Mini is built from Mesita's screens and Mesita Business's pieces (Pato, 2026-12-26: "make sure to reuse a lot of components from both apps"). A route in `mini/src/app` renders a shared screen; nothing under `mini/` draws one.

- **What an app has** is one table, `shared/src/lib/app-features.ts`: `bids` and `discovery`, both off in Mini. A shared screen that differs asks one of those switches, never the app's name, so Mini's Pay, tickets and Me show no bid, no place page, no Saved, Add a place, Referrals or Share.
- **Only the guest's own places.** The Wallet, Pay's list and Buy Credits read `consumer-my-places-list` ([a guest's own places](../functions/my-places.md)). A place's name, and a place's notice, lead to the guest's card there (`placePath`), never to a place page, because Mini has none. Buy Credits (`/place/<id>/offers`), Reserve (`/reserve/<id>`) and Pay Bill (`/pay/code?placeId=`) for a place that is not one of theirs go back to the Wallet (`OwnPlaceOnly`, around each of those three routes). That is a convenience and not a lock: the server's doors answer for any place by their own rules, so a list that could not be read lets the page through. A bill already open is the guest's wherever it is.
- **Three pages, no bottom bar** (Pato, 2026-12-26): Wallet, Pay and Me each wear Mini's header (`components/mini-header.tsx`), a dark band with the wordmark, which opens the Wallet, and two pills, Pay and Me. With Payments off there is no Pay pill.
- **Wallet** (`my-wallet-screen.tsx`) is the guest's cards in one stack, like a phone's wallet: the last used in front and whole, the others showing their name and credits behind it. A card (`WalletCard`) shows the credits, one note and the visits card's stamps, the last one the reward. A tap opens it alone, over one main button (Pay Bill while there are credits to spend now, else Buy Credits: credits still on their way pay nothing yet), the other actions as tiles and Count my visit; a second tap opens the card's own page, and the cards waiting at the foot bring the stack back. One card alone stands open. Under the stack, Scan QR adds another card.
- **The cards are plain** (`card-look.ts`; Pato, 2026-12-26: "use minimal and keep shit cleaner"): white, a thin edge, dark words and stamps, the place's picture big. A bonus still to land shows as a green pill beside the one note for whatever else waits there, the most pressing first: a bill, a reward, a purchase being confirmed, a refund (`cardNote`). The refund is the note also while a bonus waits, so money coming back is always said.
- **Pay** (`mini-pay-screen.tsx`) is three tiles and nothing else: Pay Bill, Buy Credits, Send Gift. **Me** is Mesita's, with Payment methods as one more cell.
- **Scan** and a place's link open **Add this card** (`add-card-link-screen.tsx`); adding is a tap, never the link itself. Its header is drawn in every state, so there is always a way back; a wallet that could not be read, and a tap with no connection, say so with Try again. A place that owes the guest a refund says so on its card.
- **The visits card** (`visits-card-screen.tsx`): the place's name, the picture with its stamps, the QR the staff scan, the count and the reward. A paused card shows no QR, and no Count my visit on the Wallet or on the card's page: the list does not say a card is paused, so the opened card asks the card's own read (`stampsQuery`), and the button shows until that answers. The card is read once; its count is read again every 4 seconds while the page shows.
- **Offline** the wallet and Pay's lists show what they last read, under the time it was read; with nothing read yet they say No connection, with Try again, under their header. A read never spins forever: offline it waits and never fails, and that is said too (`notRefreshed`).
- **Links** (`readMiniLink` in `features/auth/links.ts`): `rewards.mesita.ai/<place id>`, the address of the place's printed QR, opens Add this card; a gift opens its claim; an address Mini has opens itself; anything else opens the Wallet. Never a browser, a store or another app.
- **App links.** Mini's store builds declare its own host, `rewards.mesita.ai`: Associated Domains on iPhone (`applinks:rewards.mesita.ai`) and an intent filter on Android (`links` in `shared/app-config.js`, one row an app). They are in from the first signed build, because an app's first provisioning profile is made with the capability and adding it later needs a build signed in to Apple. The site does **not** serve the association files yet, so a printed QR still opens the web: that waits for the pilot to read, since it changes what the printed QR opens.
- **It names no other app.** `openOtherApp` does nothing in Mini. Its one mention of the product is "Powered by Mesita" on a card, under the wordmark in its header.
- **Its own words** are one small catalog, `shared/src/lib/i18n/locales/mini/`: the sentences Mini says differently, by the same keys as the catalogs, written over them when the app starts (`lib/i18n/own-words.ts`); [the backend's texts](../languages/backend-texts.md) skip those keys, since theirs are Mesita's sentences. So no screen asks which app it is to pick a sentence. There Mini says "we" or "the app" where Mesita names itself, "a restaurant" for a place with no name, food and drinks and never a meal, and Buy Credits where Mesita says Find a place; empty Reservations has no button, since Mini has no place to find. A sentence that names who pays the guest (a refund, locked credit) keeps Mesita's name in Mini too. Spanish says comensal, never invitado.
- **The server knows it** by `x-mesita-app: mini`: its own update gate (`MOBILE_MIN_CONTRACT_MINI`, so raising Mesita's never closes Mini), its own push rule ([Notifications and push](../notifications/notifications-and-push.md#mesita-mini)) and its own Stripe return (`app=mini`, `mini-dev`).

What the pieces are: `CardFace` (the card on a place's own page, and Mesita's loyalty card), `Mark`, `RewardPicture` (the stamps, moved from Mesita Business), `QrCode` (the guest QR, the visits card and Business's poster), `CardActions`, `LastUpdated`, `PoweredBy`.

## Mesita Business

- **Signed out** it is one screen, Sign in (`features/business/screens/sign-in-screen.tsx`): the wine band, then Sign in with Google (`signInAsBusiness`), "or", the email that gets an 8-digit code and then the code (`sendBusinessEmailCode`, `verifyBusinessEmailCode`; the web's words, MESITA-7582), and a quiet line that opens Mesita for a guest who opened the wrong app.
- **Signed in** it is the Business frame at `/business`, the web console's twin ([The Business side](business-side.md)). An account signed in some other way (Apple, phone) meets the Google door there.
- Its own root screens, each in one group of `BUSINESS_ROUTE_GROUPS` (`features/auth/routes.ts`, [who may open what](route-access.md)): `index` (a redirect), `sign-in`, `business/`, `delete-account` (the guest app's Delete account screen: one account, closed in either app), `update`, and `kit` in development and simulator builds.
- **Account** has Open Mesita (the guest app, else mesita.ai) and Delete account, which both stores ask of an app you can sign up in.
- **Links:** `mesita-business://business/...` and a business.mesita.ai page by its web name open that page (`readBusinessLink` in `features/auth/links.ts`); a mesita.ai page opens in the browser.
- **Push:** it registers this install for any signed-in account, a finished guest profile or not, so a team's bid push reaches a place's owner. Each app registers as itself (`app`, MESITA-6834): team pushes reach Mesita Business, guest notices reach Mesita, so a person with both apps gets each push once ([Notifications and push](../notifications/notifications-and-push.md)). A tapped bid push opens Bids on that bid, here; a guest's push tapped here opens Mesita, else mesita.ai (`tapOpens` in `features/notifications/push.ts`).

## Between the two

`shared/src/lib/other-app.ts`: from Mesita a Business link opens the page on business.mesita.ai in the in-app browser, installed or not, until Mesita Business [opens to places](business-app-later.md#what-opening-it-takes). From Mesita Business a guest's page opens in Mesita by its scheme (`extra.otherScheme`, the same variant's), else on the web.

- Mesita's **Business** tile on Me, **Claim this business** on a place and Upgrade's claim, a **Premier** notice and a team's **bid push** open business.mesita.ai.
- Mesita's sign-in has no Business line. A business.mesita.ai link opens in Mesita's browser.
- Business's Profile **Preview** opens the place in Mesita, else on mesita.ai.
- A Stripe return comes back through `landing.mesita.ai/app/return?to=…&app=<x>`, where `<x>` is the build's scheme after `mesita-` (`dev`, `business`, `business-dev`, `mini`, `mini-dev`), so each app gets its own return (`webReturnUrl`, and `apps/web-landing` `src/lib/app-return.ts`).

## Checks

`pnpm check`, from `apps/mobile`, is CI for every app. `pnpm typecheck` types each file against its own app's routes (`scripts/typecheck.mjs`): in `consumer/`, Mesita's tree for its routes, `shared/` and `test/`; in `business/`, Mesita Business's tree for its own files; in `mini/`, Mini's tree. `pnpm export` exports each app's bundle into its `dist/`. `pnpm install-check` runs `expo install --check` in each app. `lint/check-top-band.mjs` holds every tree. `pnpm start`, `pnpm start:business` and `pnpm start:mini` start each app's development server.

## Still to do outside the repo

Mesita Business has its EAS project (`@canzeco/mesita-business`, its id in `business/app.config.ts`) and its App Store Connect record (its id in `business/eas.json`); its first builds went to TestFlight on 2026-12-16. Its EAS `preview` environment has the Maps key; `production` still needs the Maps key and the Sentry DSN, and a production build stops without them (`shared/app-config.js`). The Play listing, the store text, and `mesita-business://**` and `mesita-business-dev://**` in the Supabase Auth redirect allow-list are Pato's.

Mesita Mini has none of it yet. It needs, from Pato: its EAS project (its id goes in `mini/app.config.ts`) with the Maps key, the Sentry DSN and the Apple Pay merchant id in its environments; its App Store Connect record (its id goes in `mini/eas.json`) and its Play listing; `com.mesita.mini` and `com.mesita.mini.dev` among Supabase's Apple client ids; `mesita-mini://**` and `mesita-mini-dev://**` in the Supabase Auth redirect allow-list; Apple's and Google's push credentials; and an Apple Pay certificate for its merchant id in Stripe.

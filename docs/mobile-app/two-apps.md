# Two apps: Mesita and Mesita Business

`apps/mobile` builds two store apps from one package: **Mesita**, the guest's, and **Mesita Business**, a place's (Pato, 2026-12-13, MESITA-6832: "we are going to have two apps"). They share one account, one backend and every line of shared code; they share no screen. What Mesita Business shows, page by page, is [The Business side](business-side.md).

## What tells them apart

`APP` (consumer unless it says `business`) picks the app in `app.config.ts`; `APP_VARIANT` still picks development, preview or production inside it.

| | Mesita | Mesita Business |
| --- | --- | --- |
| Name | Mesita (Mesita Dev for the development client) | Mesita Business (Mesita Business Dev) |
| Bundle id, package | `com.mesita.consumer` (`.dev`) | `com.mesita.business` (`.dev`) |
| Scheme | `mesita`, `mesita-dev` | `mesita-business`, `mesita-business-dev` |
| Route tree | `src/app` | `src/app-business` |
| EAS project | `mesita-mobile-consumer` | `mesita-business` |
| EAS profiles | `development` · `simulator` · `preview` · `production` | the same with `business-` in front |
| Icon | the white flame on pink | the white flame on the console's wine (`assets/business/icon.png`) |
| Sign in | Apple, Google, phone | Google only |

Each app's expo-router root is its own route tree, so a bundle carries only its own screens and the features they import. `features/business` is only reachable from `src/app-business`; lint refuses an import of it from `src/app`. Mesita Business keeps the English permission strings and drops Sign in with Apple and app links.

## Mesita Business

- **Signed out** it is one screen, Sign in (`features/business/screens/sign-in-screen.tsx`): the wine band, then Continue with Google (`signInAsBusiness`), and a quiet line that opens Mesita for a guest who opened the wrong app.
- **Signed in** it is the Business frame at `/business`, the web console's twin ([The Business side](business-side.md)). An account signed in some other way meets the Google door there.
- Its own root screens, each in one group of `BUSINESS_ROUTE_GROUPS` (`features/auth/routes.ts`, [who may open what](route-access.md)): `index` (a redirect), `sign-in`, `business/`, `delete-account` (the guest app's Delete account screen: one account, closed in either app), `update`, `suspended`, and `kit` in development and simulator builds.
- **Account** has Open Mesita (the guest app, else mesita.ai) and Delete account, which both stores ask of an app you can sign up in.
- **Links:** `mesita-business://business/...` and a business.mesita.ai page by its web name open that page (`readBusinessLink` in `features/auth/links.ts`); a mesita.ai page opens in the browser.
- **Push:** it registers this install for any signed-in account, a finished guest profile or not, so a team's bid push reaches a place's owner. Each app registers as itself (`app`, MESITA-6834): team pushes reach Mesita Business, guest notices reach Mesita, so a person with both apps gets each push once ([Notifications and push](../notifications/notifications-and-push.md)). A tapped bid push opens Bids on that bid, here; a guest's push tapped here opens Mesita, else mesita.ai (`tapOpens` in `features/notifications/push.ts`).

## Between the two

`src/lib/other-app.ts` opens a path in the other app by its scheme (`extra.otherScheme`, the same variant's) and, when that app is not installed, the same page on the web in the in-app browser.

- Mesita's **Business** tile on Me, **Claim this business** on a place and Upgrade's claim, a **Premier** notice and a team's **bid push** open Mesita Business, else business.mesita.ai.
- Mesita's sign-in has no Business line. A business.mesita.ai link opens in Mesita's browser.
- Business's Profile **Preview** opens the place in Mesita, else on mesita.ai.
- A Stripe return comes back through `landing.mesita.ai/app/return?to=…&app=<x>`, where `<x>` is the build's scheme after `mesita-` (`dev`, `business`, `business-dev`), so each app gets its own return (`webReturnUrl`, and `apps/web-landing` `src/lib/app-return.ts`).

## Checks

`pnpm typecheck` types each file against its own app's routes (`scripts/typecheck.mjs`): Mesita's tree for everything but Business's own files, then Mesita Business's tree for `src/app-business` and `features/business`. `pnpm export` exports both bundles. `lint/check-top-band.mjs` holds both trees.

## Still to do outside the repo

The Mesita Business EAS project (`APP=business eas init`, then its id in `BUSINESS_PROJECT_ID`), the `com.mesita.business` App Store Connect record and Play listing, its store text, and `mesita-business://**` and `mesita-business-dev://**` in the Supabase Auth redirect allow-list are Pato's. Until then the business app runs and exports here, and an EAS build of it stops.

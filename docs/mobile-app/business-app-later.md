# Mesita Business on the phone: the website's twin, paused

**Mesita Business on the phone is the Business website as an app.** It has the same pages, boxes, words, rules and server as business.mesita.ai, and it decides nothing of its own. **It is paused** (Pato, 2026-12-29, MESITA-8132: "Sí, déjala pausada"): no build, no store release and no page that offers it until he says so. It is not removed: its code stays and CI keeps compiling it. Places use the website. It was deprecated from 2026-12-17 to 2026-12-21, then returned to the MVP (MESITA-7577), and is behind the website. The plan's short version is [Future › Business phone app](../future/business-phone-app.md).

## Two surfaces, one rule

Business has two surfaces, the website and this app (Rules §2). A PR that changes one side only carries a line of its own in its body, which `closes.yml` checks:

- `Business: MESITA-<id>`, the issue that carries the twin;
- `Business: none — <why>`, at least four words, when the other side needs nothing.

The phone side is `apps/mobile/business/src` (its routes and features) and `apps/mobile/shared/src/components/side-menu.tsx`; the web side is `apps/web-business/src`. Test files do not count. **While the app is paused, a web change carries `Business: none — the phone app is paused`**, so web work is never blocked on the phone.

## Who uses what

| Who | Uses | Where |
| --- | --- | --- |
| Guests | Mesita, the phone app | The App Store and Google Play |
| Places | Mesita Business, the website | business.mesita.ai |
| Waiters | Mesita Service, a web page | Opens when they scan a guest's Pay Bill QR ([Mesita Service](../pay-bill/mesita-service.md)) |

## Why both

- The website needs no download and no store review, and a fix reaches every place at once.
- The app can push to a place's team, and a live bid must be answered within 10 minutes ([Bids](../bids/README.md)). While it is paused, that push goes to the owner's Mesita app instead, and a tap opens the bid on business.mesita.ai.

## How the twin works

1. **One server.** Both call the same `business-*` Edge Functions, so a change saved on one shows on the other. The server checks who you are on every call.
2. **One set of words.** `deno task sync-shared` copies the website's words into the app. Nobody retypes them.
3. **One target.** Where the two differ, the website is right ([The mirror rule](business-side.md#the-mirror-rule)).
4. **Only the controls change,** where a phone has its own: a window is a sheet, a table is a list of rows, a file picker is the photo picker ([Where the phone's control differs](business-side.md#where-the-phones-control-differs)).

| Page | Website | App |
| --- | --- | --- |
| Sign in · Places · Add · Claim · Join · Account | Yes | The same |
| Activity · Profile · Prepaid · Business · Card · Admin | Yes | The same |
| Partner › QR, the sheet to print | Yes | Not yet: part of the catch-up |
| Bids | Yes | The same, and a push when one arrives |
| Premier | Shows and sells it | Shows it, sells nothing ([store rules](store-rules.md)) |

How each page is built on the phone is [The Business side](business-side.md) and [page by page](business-pages.md). How it lives beside Mesita in one codebase is [Two apps](two-apps.md).

## The catch-up

When the pause ends, MESITA-7577 splits the work into pieces, each catching one area up to the website as it is that day: the rule and this check (A1), the frame (menu, routes, links, look), sign-in, Places and Account, Profile, Team, Activity, Payments, Premier and Admin, then the phone Docs. Since the freeze the website gained Team, Reservations, the Commerce words, Admin's Lifecycle and the new Photos, and lost organizations.

## What opening it takes

Until then nothing offers it: the Businesses section of [the Mesita page](../guest-web/app-and-business.md) shows the web portal, the bar on top of business.mesita.ai is hidden ([The app bar](../design/console-kits.md)), Account there says nothing of phone notifications, and Mesita opens every Business link on business.mesita.ai.

0. Pato ends the pause.
1. The catch-up above lands.
2. The stores are finished: the Google Play listing, the store text, the `production` keys of its EAS project and the Auth redirect allow-list ([Two apps](two-apps.md#still-to-do-outside-the-repo)); Pato's, MESITA-6833.
3. Pushes are seen reaching a team's phones.
4. Both platforms are built when Pato says "build", and pass review.
5. `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` are set on Vercel, which brings back the bar with its store buttons and Account's Notifications line (MESITA-7592). Whether the Mesita page offers the app beside the portal is Pato's call then.

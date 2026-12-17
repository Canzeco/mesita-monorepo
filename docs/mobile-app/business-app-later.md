# Mesita Business on the phone: a mirror of the website, deprecated

**Mesita Business on the phone is the Business website as an app.** It has the same pages, boxes, words, rules and server as business.mesita.ai, and it decides nothing of its own. **It is deprecated** (Pato, 2026-12-17, MESITA-7225, MESITA-7226): it was built and tested, never released, and it no longer changes. Places use the website, and Mesita offers nothing else. The short version is [Future › Business phone app](../../future/business-phone-app.md).

## The MVP has one app and one website

| Who | Uses | Where |
| --- | --- | --- |
| Guests | Mesita, the phone app | The App Store and Google Play |
| Places | Mesita Business, the website | business.mesita.ai, on a computer or in a phone's browser |
| Waiters | Mesita Service, a web page | Opens when they scan a guest's Pay Bill QR ([Mesita Service](../pay-bill/mesita-service.md)) |

## Why the website, and why not the app

- The website already does everything the app does. It needs no download and no store review, and a fix reaches every place at once.
- An owner can buy Premier on it. The phone app sells no Premier today ([What the stores let the phone app sell](store-rules.md)).
- The one thing the app adds is push to a place's team, and the only team push is a live bid, which must be answered within the hour. Bids do not launch either ([Why bids are off](../bids/launching-bids.md)).
- Nothing else a place must answer needs the app: Mesita phones the place for a [reservation](../reservations/README.md), and the waiter takes a bill on any phone.

The reason to bring it back would be something a place must answer quickly, such as bids.

## How the mirror worked

1. **One server.** Both call the same `business-*` Edge Functions, so a change saved on one shows on the other. The server checks who you are on every call.
2. **One set of words.** `deno task sync-shared` copies the website's words into the app. Nobody retypes them.
3. **One target.** Where the two differ, the website is right ([The mirror rule](business-side.md#the-mirror-rule)). Since 2026-12-17 nobody corrects the app, so the two drift apart.
4. **Only the controls change,** where a phone has its own: a window is a sheet, a table is a list of rows, a file picker is the photo picker. The whole list is [Where the phone's control differs](business-side.md#where-the-phones-control-differs).

| Page | Website | App |
| --- | --- | --- |
| Sign in with Google · Places · Add · Claim · Account | Yes | The same |
| Activity · Profile · Commerce · General · Admin | Yes | The same |
| Bids (off today) | Yes | The same, and a push when one arrives |
| Premier | Shows and sells it | Shows it, sells nothing |

How each page is built on the phone is [The Business side](business-side.md) and [page by page](business-pages.md). How it lives beside Mesita in one codebase is [Two apps](two-apps.md).

## What is hidden today

One switch, `BUSINESS_APP_OPEN`, in `src/lib/business-app-open.ts` of `apps/web-business` and of `apps/web-landing`. While it is false:

- business.mesita.ai has no blue "Get the app" bar;
- mesita.ai/business offers only business.mesita.ai, with no iPhone or Android button;
- Get the app on mesita.ai lists only Mesita.

In Mesita, every Business link (the Business tile on Me, Claim on a place, a Premier notice) opens business.mesita.ai in the app's browser, even when Mesita Business is installed (`openOtherApp`, from the next build of Mesita).

The code stays in `apps/mobile/business`. CI still compiles it, because it shares code with Mesita, and nothing else keeps it current: a change to the website no longer lands on the app (Rules §2).

## What bringing it back takes

1. Pato restores the two-surface rule in Rules §2.
2. Catch up: compare every page with the website as it is that day, and correct the app.
3. Finish the stores: the Google Play listing, the store text, and the `production` keys of its EAS project ([Two apps](two-apps.md#still-to-do-outside-the-repo)).
4. Confirm that pushes reach a team's phones.
5. Build both platforms and pass store review.
6. Set `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` on Vercel, then `BUSINESS_APP_OPEN` to true in both files.

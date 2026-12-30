# Shared links on the web

The phone app shares https links on mesita.ai: a place, a gift, a reservation, a table's QR. Whoever opens one may not have the app, so mesita.ai answers each address with something useful: the place's own page, a read-only gift card, or a page that hands the same path to the app. It also publishes the two association files that let a phone open these links straight in the app. A place link is [A place on the web](place.md); this page is everything else. Every link side by side, with the app and without it, is [Links](../links/README.md).

## A gift, `/g/<token>`

`app/(guest)/g/[token]/page.tsx`. The server reads `consumer-gift-preview-get` (`lib/gift-preview.ts`, 5-second timeout) and maps it with `lib/gift-view.ts` into the card (`components/gift/GiftCardFace.tsx`, the phone's wine face and gold ribbon), "From {sender}", a status pill and a line.

| State | What shows |
| --- | --- |
| Open | **Sent** (amber), one button **Get the app to take it** to `/consumer-app`, the line "After installing, open this link again." and the `mesita://g/<token>` hand-off |
| Claimed | **Received** (green), the amount struck through, no button |
| Taken back | **Taken back** (grey) and "Your friend took this credit back.", with no card, amount, place, sender or button: the function answers with its status alone |
| 404 `gone` or 400 | "That link isn't here.", no amount and no place |
| Any other failure | A Try again state, no amount |

The status words stay English; the other lines are `guest.gift.*`. Nothing can be taken on the web, and there is no deferred deep link: after installing, the friend opens the link again. How gifts work is [Gifts](../gifts/README.md).

**The token is a secret.** The read runs on the server, nothing logs the token, no analytics event fires, `next.config.ts` sends `no-store` and `no-referrer` for `/g/*`, and the page is `noindex`.

**The gift's link card,** what a chat shows for the link, is [Link previews › A gift](../links/previews.md#a-gift).

## A place's printed QR, `/w/<place id>`

The QR a place prints from [Business › Partner › QR](../business-app/payments.md#qr) (MESITA-8190). `app/(guest)/w/[id]/page.tsx` and `components/guest/WalletPlaceView.tsx` show, in the visitor's language, the place's photo, "(place) is on Mesita.", a line saying Mesita Wallet is coming soon, one button, **See this place**, to `/place/<slug>`, and under it "Have Mesita Wallet? Open it there", `mesita-wallet://place/<id>/add` (`walletPlaceLink`). There is no store button until there is a store page to open.

- **The address is permanent:** paper cannot be changed. It holds the place's id, never its slug.
- **With a signed Mesita Wallet installed** the phone opens the app and not this page, through the association files below; on Android only once `ANDROID_WALLET_CERT_SHA256` is set.
- A place that is gone goes to the Guide, as `/place/<id>` does.
- It is `noindex` and closed in `robots.ts`: the page to index is `/place/<slug>`.
- The older paper says `https://rewards.mesita.ai/<place id>`, which [forwards here](#the-old-host-rewardsmesitaai). The scanner in the apps reads both.

## The old host, rewards.mesita.ai

The visits card's site is gone (MESITA-8195); its host only forwards. **The forward stays for good, and so do the domain and its DNS record:** places printed QR codes to it before MESITA-8190, and paper cannot be changed. Never remove `lib/old-host.ts`, and never let the domain leave the Vercel project `mesita-web-landing`.

`src/proxy.ts` hands every address of that host to `lib/old-host.ts`, in both switch states, before anything else:

| Address on rewards.mesita.ai | Answer |
| --- | --- |
| `/<place id>`, with or without a last slash, in capitals, or with a tail (`/<place id>/pay`) | 308 to `https://mesita.ai/w/<place id>` |
| Any other page: `/`, `/auth/callback`, an address that never existed | 307 to `https://mesita.ai` |
| `/.well-known/*`, `/apple-app-site-association`, `/robots.txt` | 404, plain text: a phone or a crawler asking for a file hears there is none. No app claims this host |
| Anything sent to it (a POST from an old tab) | 410 |

The query is never carried: `/auth/callback` was where Google returned with a one-time code. An address with a last slash, or one mesita.ai itself redirects (`/app`), takes one more hop and ends in the same place.

## A guarantor's link, `/guarantor/<key>`

`app/(guest)/guarantor/[key]/page.tsx` and `components/guarantor/GuarantorLinkView.tsx`: who asks, for which place, what signing means and the whole Partner account terms, from `consumer-guarantor-link-get` (`lib/guarantor-link.ts`, read on the server). An open link ends in **Get the app to sign** and the `mesita://guarantor/<key>` hand-off; a signed one shows the date and the text and never who signed, nor any debt; a replaced one says to ask the owner for another. Nothing is signed on the web. The key is a secret, treated as a gift's: `no-store`, `no-referrer`, `noindex`, never logged. It is no universal link, so the text is always read here first ([The guarantor](../credit-lines/the-guarantor.md)).

## Every other app-only address

`/pay/…`, `/wallet/…`, `/me/…`, `/reserve`, `/reservation/…`, `/reservations` and `/saved` are the `(guest)/[...path]` page: the app's photo in the guest frame (`components/guest/AppHandoff.tsx`) with one line, "This link opens in the Mesita app.", and the same path as a `mesita://` link. These pages are `noindex`, and `next.config.ts` sends `no-referrer` for their roots.

- `/wallet/gift/<token>` is a 307 to `/g/<token>`.
- `/sign` is a 307 to `/consumer-app`.
- Any other root is a 404, as is an address under `place` that its own pages do not draw.

## The app's association files

`app/.well-known/apple-app-site-association/route.ts` and `app/.well-known/assetlinks.json/route.ts`, both built by `lib/app-association.ts` from two public, non-secret server env values:

- `APPLE_TEAM_ID` (ten capitals and digits);
- `ANDROID_CERT_SHA256` (colon-separated SHA-256 fingerprints, comma-separated for the upload key and Play's signing key);
- `ANDROID_WALLET_CERT_SHA256`, the same for Mesita Wallet; not set yet, and without it Android's file names Mesita alone.

Each file is JSON (`application/json`), served without a redirect and cached an hour, for the app `com.mesita.consumer` and the paths in `APP_LINK_PATHS` (`/place/*`, `/g/*`, `/me/tickets`, `/me/tickets/*`), the same prefixes `apps/mobile/shared/app-config.js` declares, and for Mesita Wallet (`com.mesita.mini`) `/w/*` alone. With its values unset or malformed, a route answers a plain 404, so nothing wrong is ever published. Both are static segments, so they win over the `[...path]` page, and the proxy does not match `.well-known`, in either switch state. Vercel binds env values to a deployment, so setting them takes a redeploy.

The first two values are set on the project's production environment (MESITA-6907): the Apple Team ID of the developer account, and the SHA-256 of the one Android keystore EAS signs every build with. When Google Play starts signing the store build with its own key, that key's SHA-256 is added after a comma, or links stop opening the Play build. What each phone does with the files is [Routing › Incoming links](../mobile-app/routing.md#incoming-links).

## `/app/return`

`app/app/return/route.ts` is how a hosted page (Stripe Checkout) gets back into the phone app: it answers a page that sends the phone to `mesita://<to>` at once, with an Open Mesita button for a browser that does not follow. `to` must be a plain app path (one leading slash, safe characters, an optional query; no scheme, no second slash), so the page can never send anyone to another site; a bad `to` reads "This link can't be opened. Go back to the app you paid in." `app=` picks another build's scheme: `dev`, `wallet`, `wallet-dev`, `business`, `business-dev`, each `mesita-<app>`, and the page names the app it opens. An `app` it does not know opens nothing: it reads "Go back to the app you paid in." It sits outside the guest group, answers in both switch states, and is `noindex`.

## The switch off

`src/proxy.ts` matches every guest root of `lib/app-return.ts` and answers each with the "Open Mesita" page (`openInAppPage`): the same path as a `mesita://` link (a printed QR as Mesita Wallet's own), `no-store`, `no-referrer`. A shared link therefore keeps working while the guest web is hidden ([What the guest web is](overview.md#the-switch-guest_web)).

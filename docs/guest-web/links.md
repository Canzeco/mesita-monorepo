# Shared links on the web

The phone app shares https links on mesita.ai: a place, a gift, a referral code, a reservation, a table's QR. Whoever opens one may not have the app, so mesita.ai answers each address with something useful: the place's own page, a read-only gift card, the referral code with a copy button, or a page that hands the same path to the app. It also publishes the two association files that let a phone open these links straight in the app. A place link is [A place on the web](place.md); this page is everything else. Every link side by side, with the app and without it, is [Links](../links/README.md).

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

## A voucher's link, `/v/<key>`

Not built yet; the server is, and it is off ([Quick Checkout](../vouchers/quick-checkout.md)). It is where whoever holds a paid voucher signs in and takes its credit, on the web. The key is a secret, so the page must send `no-store` and `no-referrer`, be `noindex`, and load no analytics that record its path. `/v/ready` is the page Stripe returns to.

## A referral link, `/r/<CODE>`

**Closed today:** the link goes on to `/add` ([Referrals](../referrals/README.md)). Open, it works like this. `app/(guest)/r/[code]/page.tsx` and `components/referral/ReferralCodeView.tsx`: what the phone's Me › Referrals shares. It is anonymous and writes nothing; the page itself reads nothing. It shows the code (normalised by `lib/referral-code.ts` on the server's rules, 3 to 15 letters and digits; an 8-symbol code drawn before MESITA-6740 shows as XXXX-XXXX), one line, **Copy code** (copies it without the hyphen), **Add a place with this code** (`/add?code=<CODE>`, MESITA-6759), the `mesita://r/<CODE>` hand-off, and the `/consumer-app` page below. It keeps the code in the browser for 30 days, so `/add` applies it later (MESITA-6809). A string that could never be a code shows the `/consumer-app` page alone. It is `noindex` in metadata and header, and disallowed in robots.txt. How codes work is [Referrals](../referrals/README.md).

**The code's link card** (MESITA-6906) is `/og/referral/<CODE>.jpg` (`app/og/referral/[file]/route.tsx`, drawn through `lib/og-draw.ts` and `sharp`, cached an hour): Mesita's wine edge to edge, the logo, the code large on a white ticket, and "20% off adding your restaurant to Mesita". It carries no referrer name or photo. `lib/referral-link-card.ts` writes the page's title ("Code PATO: 20% off adding your restaurant to Mesita") and description; like the card, they stay English, and the tab's title follows the request's language.

Only the link tags and the image ask the server whether the code is live: the anonymous check `/add` makes (`consumer-place-create-anonymous-get` with `partner_code`), run on the server with a 4-second wait, its answer kept ten minutes, because the check counts ten a day for an address and the server's address is shared.

| The check says | Link tags and image |
| --- | --- |
| The code is live | The code's card, with the server's percent |
| Unknown, ended or expired, or codes are off | The site's own card, `/opengraph-image`, and the site's title |
| Nothing (a failure, a late answer, the limit) | The code's card with 20%, the twin of the server's `PARTNER_DISCOUNT_PERCENT` (a test fails when they differ): a chat app keeps a link's first preview, and the page shows the code with no read anyway |
| A string that could never be a code | The site's own card |

## A guarantor's link, `/guarantor/<key>`

`app/(guest)/guarantor/[key]/page.tsx` and `components/guarantor/GuarantorLinkView.tsx`: who asks, for which place, what signing means and the whole Merchant account terms, from `consumer-guarantor-link-get` (`lib/guarantor-link.ts`, read on the server). An open link ends in **Get the app to sign** and the `mesita://guarantor/<key>` hand-off; a signed one shows the date and the text and never who signed, nor any debt; a replaced one says to ask the owner for another. Nothing is signed on the web. The key is a secret, treated as a gift's: `no-store`, `no-referrer`, `noindex`, never logged. It is no universal link, so the text is always read here first ([The guarantor](../credit-lines/the-guarantor.md)).

## Every other app-only address

`/pay/…`, `/wallet/…`, `/me/…`, `/reserve`, `/reservation/…`, `/reservations` and `/saved` are the `(guest)/[...path]` page: the `/consumer-app` page in the guest frame (`components/guest/AppHandoff.tsx`) with one line, "This link opens in the Mesita app.", and the same path as a `mesita://` link. These pages are `noindex`, and `next.config.ts` sends `no-referrer` for their roots.

- `/wallet/gift/<token>` is a 307 to `/g/<token>`.
- `/sign` is a 307 to `/consumer-app`.
- Any other root is a 404, as is an address under `place` that its own pages do not draw.

## The app's association files

`app/.well-known/apple-app-site-association/route.ts` and `app/.well-known/assetlinks.json/route.ts`, both built by `lib/app-association.ts` from two public, non-secret server env values:

- `APPLE_TEAM_ID` (ten capitals and digits);
- `ANDROID_CERT_SHA256` (colon-separated SHA-256 fingerprints, comma-separated for the upload key and Play's signing key).

Each file is JSON (`application/json`), served without a redirect and cached an hour, for the app `com.mesita.consumer` and the paths in `APP_LINK_PATHS` (`/place/*`, `/g/*`, `/me/tickets`, `/me/tickets/*`, `/me/partners`, `/me/referrals`), the same prefixes `apps/mobile/shared/app-config.js` declares. A referral link, `/r/<CODE>`, is left out on purpose: it opens the web. With its value unset or malformed, a route answers a plain 404, so nothing wrong is ever published. Both are static segments, so they win over the `[...path]` page, and the proxy does not match `.well-known`, in either switch state. Vercel binds env values to a deployment, so setting them takes a redeploy.

Both values are set on the project's production environment (MESITA-6907): the Apple Team ID of the developer account, and the SHA-256 of the one Android keystore EAS signs every build with. When Google Play starts signing the store build with its own key, that key's SHA-256 is added after a comma, or links stop opening the Play build. What each phone does with the files is [Routing › Incoming links](../mobile-app/routing.md#incoming-links).

## `/app/return`

`app/app/return/route.ts` is how a hosted page (Stripe Checkout) gets back into the phone app: it answers a page that sends the phone to `mesita://<to>` at once, with an Open Mesita button for a browser that does not follow. `to` must be a plain app path (one leading slash, safe characters, an optional query; no scheme, no second slash), so the page can never send anyone to another site; a bad `to` reads "This link can't be opened. Go back to the app you paid in." `app=` picks another build's scheme: `dev`, `business`, `business-dev`, `mini`, `mini-dev`, each `mesita-<app>`, and the page names the app it opens. An `app` it does not know opens nothing: it reads "Go back to the app you paid in." It sits outside the guest group, answers in both switch states, and is `noindex`.

## The switch off

`src/proxy.ts` matches every guest root of `lib/app-return.ts` and answers each with the "Open Mesita" page (`openInAppPage`): the same path as a `mesita://` link, `no-store`, `no-referrer`. A shared link therefore keeps working while the guest web is hidden ([What the guest web is](overview.md#the-switch-guest_web)).

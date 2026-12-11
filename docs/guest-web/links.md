# C1.3 Shared links on the web

How `apps/web-landing` answers the links the phone shares, all behind `GUEST_WEB` ([C. The landing](overview.md)).

## A gift, `/g/<token>`

`app/(guest)/g/[token]/page.tsx`. The server reads `consumer-gift-preview-get` (`lib/gift-preview.ts`, 5 s timeout) and maps it with `lib/gift-view.ts`: the card (`components/gift/GiftCardFace.tsx`, the phone's wine face and gold ribbon), "From {sender}", the status pill and a line.

| State | What shows |
| --- | --- |
| Open | **Sent** (amber), one button **Get the app to take it** to `/app`, the line "After installing, open this link again." and the `mesita://g/<token>` hand-off |
| Claimed | **Received** (green), the amount struck through, no button |
| Taken back | **Taken back** (grey) and "Your friend took this credit back.", with no card, amount, place, sender or button: the function answers with its status alone |
| 404 `gone` or 400 | "That link isn't here.", no amount and no place |
| Any other failure | A Try again state with no amount |

The status words stay English; the other lines are `guest.gift.*`. Nothing can be taken on the web, and there is no deferred deep link.

**The token is a secret.** The read runs on the server, nothing logs the token, no analytics event fires on `/g`, `next.config.ts` sends `no-store` and `no-referrer` for `/g/*`, and the page is `noindex`.

**The gift's link card** is `/og/gift/<token>.jpg` (`app/og/gift/[file]/route.tsx`, `sharp` through `lib/og-draw.ts`, cached 300 s): an ink panel with the amount, the place and the sender, and the place's photo at the right. A claimed gift's says Claimed and strikes the amount. Its words stay English, because a crawler has no language. A gone or taken-back link, a failed read or a place with no photo gets the landing's own card, `/opengraph-image`. `lib/gift-link-card.ts` writes the page's title and description.

## A Referrals link, `/r/<CODE>`

`app/(guest)/r/[code]/page.tsx` and `components/referral/ReferralCodeView.tsx`: what Me › Referrals shares. It is anonymous, with no read and no write. It shows the code (normalized by `lib/referral-code.ts`, the server's rules; a drawn code shown XXXX-XXXX), one line, **Copy code** (copies it without the hyphen), the `mesita://r/<CODE>` hand-off, and the `/app` page below. A string no code could be shows the `/app` page alone. It is `noindex` in metadata and header, and disallowed in robots.txt.

## Every other app-only address

`/pay/…`, `/wallet/…`, `/me/…`, `/reserve`, `/reservation/…`, `/reservations` and `/saved` are the `(guest)/[...path]` page: the `/app` page in the frame (`components/guest/AppHandoff.tsx`), with one line, "This link opens in the Mesita app.", and the same path as a `mesita://` link.

- `/wallet/gift/<t>` is a 307 to `/g/<t>`.
- `/sign` is a 307 to `/app`.
- Any other root is a 404, as is an address under `home`, `place` or `search` that their own pages do not draw.
- `no-referrer` for these roots comes from `next.config.ts`.

## The app's association files

`app/.well-known/apple-app-site-association/route.ts` and `app/.well-known/assetlinks.json/route.ts`, both built by `lib/app-association.ts`, from two public, non-secret server env values:

- `APPLE_TEAM_ID` (ten capitals and digits);
- `ANDROID_CERT_SHA256` (colon-separated SHA-256 fingerprints, comma-separated for the upload key and Play's signing key).

Each file is JSON, `application/json`, no redirect, cached an hour, for app `com.mesita.consumer` and the paths `APP_LINK_PATHS` (`/place/*`, `/me/tickets`, `/me/tickets/*`, `/me/partners`, `/me/referrals`), the same prefixes `apps/mobile/app.config.ts` declares. With its value unset or malformed a route answers a plain 404, so nothing wrong is ever published. Both are static segments, so they win over the `[...path]` page, and the proxy does not match `.well-known`, in either switch state. The values are read per request, but Vercel binds env to a deployment, so setting them takes a redeploy.

## `/app/return`

`app/app/return/route.ts` is Stripe's way back: it opens the phone app. It is outside the guest group and answers in both switch states.

## The switch off

`src/proxy.ts` matches every guest root of `lib/app-return.ts` (`g`, `r`, `place`, `pay`, `wallet`, `me`, `home`, `search`, `reserve`, `reservation`, `reservations`, `saved`, `sign`) and answers each with the "Open Mesita" page (`openInAppPage`: the same path as a `mesita://` link, `no-store`, `no-referrer`). Any other unknown address is the `(guest)` layout's 404.

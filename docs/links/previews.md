# Link previews

When a Mesita link is pasted into WhatsApp, iMessage or any chat, the chat shows a card: a picture, a title and a line. The chat's crawler asks mesita.ai for the page, reads its link tags (Open Graph and Twitter), and fetches the picture they name. This page says what card each shared link gets, where its words and picture come from, and what a gone or broken link shows instead. What the links themselves do is [Links](README.md).

## What every card shares

- **Size.** 1200×630, the standard large preview.
- **The words stay English.** A crawler has no language, so a card's title, line and drawn words are English in every market. Only the browser tab's title follows the visitor's language.
- **A chat keeps the first card it saw.** WhatsApp and others store a link's preview by its address and do not ask again. So a card that can change has more than one address, and a page waits long enough for its data that the first card is the right one.
- **Drawn on mesita.ai.** `next/og` draws each card on the server (`apps/web-landing/src/app/og/`). Nothing about a place or a gift is sent to an outside image service.
- **A photo card is a JPEG.** `next/og` makes a PNG, and a PNG with a photo in it runs past about 300 KB, where WhatsApp drops the preview. `jpegResponse` in `lib/og-draw.ts` re-encodes it with `sharp` (quality 80, mozjpeg). Both routes run on Node for that.
- **Fonts.** Fraunces for the big line and Inter for the rest, fetched from Google as TrueType at run time and kept for the server instance (`loadGoogleFont`). A font that fails to load is retried on the next card; the card is drawn without it.
- **The fallback is always the site's card.** A link that is gone, a read that fails, a missing photo or a failed draw answers a 302 to `/opengraph-image`. A card never shows an error.
- **Outside the switch.** `/og/*` is not a guest address, so the pictures are served whether the guest web is on or off. The pages are not: with the guest web off, a place or gift address answers the plain "Open Mesita" page, which has no link tags, so a chat shows no card.

## At a glance

| Link | Card | Title and line |
| --- | --- | --- |
| A place, `/place/<slug>` | `/og/place/<slug>.jpg`: the place's photo, name, line and the Mesita mark | The place's name; price · family · zone |
| A gift, `/g/<key>` | `/og/gift/<key>.jpg`: the amount, the place, the sender and the place's photo | "MX$100 of credit at Orinoco"; "From Patricio on Mesita. Get the app to take it." |
| A referral code, `/r/<CODE>` | The site's card | The site's own |
| Anything else on mesita.ai | The site's card | The site's own |

## A place

`lib/place-metadata.ts` writes the tags and `app/og/place/[file]/route.tsx` draws the picture; `lib/place-preview.ts` holds the words both use, so they always match.

- **The card.** The place's first photo across the top (its profile photo when it has no gallery), and under it a white band with the name, the line and the Mesita mark. A long name steps down in size to stay on one line.
- **The line** is what is known of price, family and zone, in that order: "$$ · 🌮 Tacos · Tecnológico". A missing part is left out, never guessed. There are no Google stars.
- **Title and description** are the name and the same line. The picture's alt text is both.
- **Where the data comes from.** The same server read the place's page uses (`readPlaceRecordOnce` for the tags, `fetchPlaceDetail` for the picture).
- **One address.** The tags name the place by its slug, never its id and never with `?s=`, so every spelling of the link shows one card.
- **Fallback.** A place that is gone, a place with no photo, a failed read or a failed draw gets the site's card. When the page's read fails, the page keeps the site's tags too.
- **Cache.** A day, in the browser and at the edge, and served stale for up to seven more while a new one is drawn.

The page itself is [A place on the web](../guest-web/place.md).

## A gift

`lib/gift-link-card.ts` writes the tags and `app/og/gift/[file]/route.tsx` draws the picture.

- **The card.** An ink panel on the left: a gift box, "Gift card", the amount, "at {place}", and the sender's photo (or their initial) beside "From {first name}" and "on Mesita". The place's photo fills the right.
- **Title and description.** "MX$100 of credit at Orinoco" and "From Patricio on Mesita. Get the app to take it." A sender with no name reads "a friend".
- **Claimed.** Once someone takes the gift the card changes: a "Claimed" pill over the amount, the amount struck through, the photo dimmed under a CLAIMED stamp. The title starts "Claimed:" and the description ends "Someone already took it." The claimed picture has its own address (`&claimed=1`), so a cache holding the open card never answers for it. A chat that already showed the open card keeps it; only a chat that unfurls the link after the claim sees Claimed.
- **Where the data comes from.** The public preview, `consumer-gift-preview-get`, read on the server; the key is never logged. It gives only the status, amount, place and the sender's first name and photo ([Gift links](../gifts/gift-links.md#the-preview-before-sign-in)).
- **The page waits for it.** The gift page gives the read 5 seconds before it writes its tags (the picture route gives it 4), because a slow first read would leave the chat with the site's card for good.
- **Fallback.** A link that is gone or taken back, a failed read, or a place with no photo gets the site's card, and the page's tags name no amount and no place.
- **Cache.** Five minutes, because a gift changes when it is taken. The address carries `?v=1`, the design's version: a new design gets a new number so chats fetch it.

The page itself is [Guest web › A gift](../guest-web/links.md#a-gift-gtoken).

## A referral code

A referral link has no card of its own yet: `/r/<CODE>` sets only its tab title, so a chat shows the site's card and the site's title and line. Its own card, with the code on it, is MESITA-6906.

## The site's card

`app/opengraph-image.tsx`: "Mesita", "Enjoy more and pay less." and "Find a place · book a table · get extra to spend" on the pink gradient. It is drawn once, at build time, as a PNG (it holds no photo, so it stays small). Its title is "Mesita — enjoy more and pay less" and its line is the site's description, both set in `app/layout.tsx`.

It is the card of the invite link (`mesita.ai/`), of Discover, Add a place, the app and Business pages, and of every app-only address (a reservation, a table's QR, Me). It is also every other card's fallback.

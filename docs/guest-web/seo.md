# Search engines

mesita.ai is built so Google can find every Mesita place: one canonical address per place, a sitemap that lists them, structured data on each place page, and robots rules that keep private links out of the index. Everything about places is behind `GUEST_WEB`; with the switch off the sitemap lists only the fixed pages.

<<<<<<< HEAD
- **One host.** `src/lib/site.ts` holds `SITE_URL`, `https://mesita.ai`. The sitemap, robots.txt, canonicals and structured data all use it.
- **The sitemap** (`src/app/sitemap.ts`, rebuilt at most once a day).
  - Static pages come from `src/lib/sitemap-static.ts`: `/`, `/business`, `/create`, `/referrals`, `/search`, `/app`, `/pricing`, `/terms`, `/privacy`, in both switch states.
  - With the switch on, `src/lib/sitemap-places.ts` adds one `/place/<slug>` per place, its `lastModified` being the place's `enriched_at` (left out when empty). It asks `consumer-catalog-list` for one rank from a fixed point in Monterrey and then `fill`s the rest of `order` in chunks of 100. A place with no slug, or a slug that is a route word, is skipped. Any failure logs and leaves only the static pages.
  - `consumer-catalog-list` is `verify_jwt = true`, so the server call works only while `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is a JWT (the legacy anon key). An `sb_publishable_` key is refused at the gateway and the sitemap falls back to the static pages.
- **One address per place.** A place's canonical address is `/place/<slug>`. The id form, or any other spelling of the slug, answers with a permanent redirect there and keeps the query string, so a share link's `?s=` is still counted. `generateMetadata` sets `alternates.canonical` to `/place/<slug>` with no query. Every card (Home, Search, Social) names the slug when it has one. `places.slug` is unique (`places_slug_key`).
- **Structured data.** The place page renders one `<script type="application/ld+json">` from `src/lib/place-jsonld.ts`, a pure function of the raw `consumer-place-get` row and the `PlaceDetail`:
  - `@type` Restaurant, CafeOrCoffeeShop, BarOrPub or Bakery from `google_types` (first match in Google's order), else LocalBusiness;
  - `name`, `url` (the canonical), `address` (street address and city, no country), `geo` when lat and lng exist;
  - `openingHoursSpecification` from the stored weekly `hours` (a closed day has no row, an unparsable range is dropped, an overnight range keeps its early close);
  - `priceRange` (the stored range, else `$` × price level), `image` (the first three photos), `telephone` when stored.
  - Never `aggregateRating` or `review`: Google's stars are Google's. Every `<` is escaped.
- **robots.txt** (`src/app/robots.ts`). Switch on: allow `/`, disallow `/g/`, `/r/`, `/app/return` and the app-only roots (`/pay/`, `/wallet/`, `/me`, `/reserve`, `/reservation`, `/reservations`, `/saved`, `/sign`). Switch off: allow `/`. Both name `https://mesita.ai/sitemap.xml`.
- **Private pages.** `next.config.ts` sends `X-Robots-Tag: noindex, nofollow` on `/g/*`, `/r/*` and `/app/return` in both switch states, and the gift page's metadata says `robots: noindex, nofollow`. Because robots.txt also disallows `/g/`, a crawler never reads that noindex; a linked token URL could still be listed by address alone, without its content.
- **Search Console.** Verifying `mesita.ai` and submitting `/sitemap.xml` is a console step on Pato's Google account.
=======
## One host, one address

`src/lib/site.ts` holds `SITE_URL`, `https://mesita.ai`. The sitemap, robots.txt, canonicals and structured data all use it, never `www`.

A place's canonical address is `/place/<slug>`. The id form, or any other spelling of the slug, answers a permanent redirect there and keeps the query string, so a share link's `?s=` still counts. `generateMetadata` sets `alternates.canonical` to `/place/<slug>` with no query. Every card links the slug when the place has one, and `places.slug` is unique (`places_slug_key`). Discover's canonical is `/`, the App page's `/app`.

## The sitemap

`src/app/sitemap.ts`, rebuilt at most once a day (`revalidate = 86400`).

- **Fixed pages** come from `src/lib/sitemap-static.ts`, in both switch states: `/`, `/business`, `/home/nearby`, `/home/popular`, `/home/social`, `/search`, `/app`, `/pricing`, `/terms`, `/privacy`. With the guest web on, `/home/*` and `/search` answer 308 to `/`, so four of these entries are redirects.
- **Places**, with the switch on, come from `src/lib/sitemap-places.ts`: one `/place/<slug>` per place, its `lastModified` the place's `enriched_at` (left out when empty). It asks `consumer-catalog-list` for one Popular rank from a fixed point in Monterrey, then `fill`s the rest of the order in chunks of 100. A place with no slug, or a slug that is a route word, is skipped. Any failure is logged and leaves only the fixed pages.
- `consumer-catalog-list` is `verify_jwt = true`, so this server call works only while `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is a JWT (the legacy anon key). An `sb_publishable_` key is refused at the gateway, and the sitemap falls back to the fixed pages.

## Structured data

The place page renders one `<script type="application/ld+json">` from `src/lib/place-jsonld.ts`, a pure function of the raw `consumer-place-get` row and the mapped place:

- `@type` is Restaurant, CafeOrCoffeeShop, BarOrPub or Bakery from `google_types` (the first match in Google's order), else LocalBusiness;
- `name`, `url` (the canonical), `address` (street address and city, no country), and `geo` when the place has coordinates;
- `openingHoursSpecification` from the stored weekly hours (a closed day has no row, an unreadable range is dropped, an overnight range keeps its early close);
- `priceRange` (the stored range, else `$` repeated by the price level), `image` (the first three photos), and `telephone` when stored.

It never writes `aggregateRating` or `review`: Google's stars are Google's. Every `<` is escaped.

## robots.txt and private pages

`src/app/robots.ts`. With the switch on it allows `/` and disallows `/g/`, `/r/`, `/app/return` and the app-only roots (`/pay/`, `/wallet/`, `/me`, `/reserve`, `/reservation`, `/reservations`, `/saved`, `/sign`). With it off it allows `/`. Both name `https://mesita.ai/sitemap.xml`.

`next.config.ts` sends `X-Robots-Tag: noindex, nofollow` on `/g/*`, `/r/*` and `/app/return` in both switch states, and the gift, referral and app hand-off pages say `noindex` in their metadata too. Because robots.txt also disallows `/g/`, a crawler never reads that noindex; a linked token address could still be listed by address alone, without its content.

## Search Console

Verifying `mesita.ai` and submitting `/sitemap.xml` is a console step on Pato's Google account.
>>>>>>> b9ccc8520e (Docs: guest web rewritten from the code (Discover, side menu, app pop-ups) and four stale lines elsewhere (MESITA-6708))

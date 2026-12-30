# Search engines

mesita.ai is built so Google can find every Mesita place: one canonical address per place, a page per city in two languages, a sitemap that lists them, structured data on each place page, and robots rules that keep private links out of the index. Everything about places is behind `GUEST_WEB`; with the switch off the sitemap lists only the fixed pages.

## One host, one address

`src/lib/site.ts` holds `SITE_URL`, `https://mesita.ai`. The sitemap, robots.txt, canonicals and structured data all use it, never `www`.

A place's canonical address is `/place/<slug>`. The id form, or any other spelling of the slug, answers a permanent redirect there and keeps the query string, so a share link's `?s=` still counts. `generateMetadata` sets `alternates.canonical` to `/place/<slug>` with no query. Every card links the slug when the place has one, and `places.slug` is unique (`places_slug_key`). A place page's title says where it is, "Name, Zone, City", each part once (`src/lib/place-metadata.ts`); the shared card keeps the name alone. Discover's canonical is `/discover`; `/consumer-app`, `/add`, `/business-portal` and the four investor pages are their own.

## A page per city

Every city in `lib/cities.ts` has a page of the Guide (MESITA-8167): `/discover/<id>` in English and `/es/discover/<id>` in Spanish, for example `/es/discover/monterrey`. The Spanish one is an address of its own because a crawler asks for a page with no language and would only read the English one. The id is a public address, so it is never renamed.

- **What a page says:** the title and the one heading are "Restaurants, cafes and bars in Monterrey" ("Restaurantes, cafés y bares en Monterrey"). Never "the best", never a count.
- **Its list is in the HTML**, each place a link (`components/guest/search/GuidePage.tsx`, `lib/guide-server.ts`): the city's own circle, asked as a pick asks it, kept an hour, slimmed to what a row draws. The page waits 1.5 s for it at most, then answers without it and the browser loads the list. `/discover` sends Monterrey's.
- **Each names itself as canonical** and the pair as `hreflang` (`en`, `es`, `x-default` the English one).
- **A city with fewer than 5 places** works for a visitor but says `noindex, follow` and stays out of the sitemap. The 5 is a judgement, one constant in `lib/guide-cities.ts`. A place counts when it sits inside the city's circle; when the count can't be read the page says nothing.
- **An unknown city** answers 404 with a link to Mesita Guide (`(guest)/not-found.tsx`). `/es/discover` redirects to `/discover`.
- **The city pickers are links** to these pages, in the address's language.
- `next.config.ts` adds Googlebot to `htmlLimitedBots`, so it reads the title, canonical and `noindex` in `<head>`; Next streams them after the page otherwise.

Place pages have one address, in English for a crawler.

## The sitemap

`src/app/sitemap.ts`, rebuilt at least once a day (`revalidate = 86400`, or sooner with the hourly read of the places).

- **Fixed pages** come from `src/lib/sitemap-static.ts`, in both switch states: `/discover`, `/mesita`, `/add`, `/investors/thesis`, `/pricing`, `/terms`, `/privacy`. `/` has no page of its own, so it is not listed.
- **Cities and places**, with the switch on, come from `src/lib/sitemap-places.ts`: both addresses of every city with 5 places or more, and one `/place/<slug>` per place, its `lastModified` the place's `enriched_at` (left out when empty). Both read `src/lib/all-places.ts`, kept an hour: it asks `consumer-catalog-list` for one rank from a fixed point in Monterrey, then `fill`s the rest of the order in chunks of 100. A place with no slug, or a slug that is a route word, is skipped. Any failure is logged and leaves only the fixed pages.
- `consumer-catalog-list` is `verify_jwt = true`, so this server call works only while `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is a JWT (the legacy anon key). An `sb_publishable_` key is refused at the gateway, and the sitemap falls back to the fixed pages.

## Structured data

The place page renders one `<script type="application/ld+json">` from `src/lib/place-jsonld.ts`, a pure function of the raw `consumer-place-get` row and the mapped place:

- `@type` is Restaurant, CafeOrCoffeeShop, BarOrPub or Bakery from `google_types` (the first match in Google's order), else LocalBusiness;
- `name`, `url` (the canonical), `address` (street address and city, no country), and `geo` when the place has coordinates;
- `openingHoursSpecification` from the stored weekly hours (a closed day has no row, an unreadable range is dropped, an overnight range keeps its early close);
- `priceRange` (the stored range, else `$` repeated by the price level), `image` (the first three photos), and `telephone` when stored.

It never writes `aggregateRating` or `review`: Google's stars are Google's. Every `<` is escaped.

## robots.txt and private pages

`src/app/robots.ts`. With the switch on it allows `/` and disallows `/g/`, `/guarantor/`, `/app/return` and the app-only roots (`/pay/`, `/wallet/`, `/me` itself and `/me/` (never `/mesita`), `/reserve`, `/reservation`, `/reservations`, `/saved`, `/sign`). With it off it allows `/`. Both name `https://mesita.ai/sitemap.xml`.

`next.config.ts` sends `X-Robots-Tag: noindex, nofollow` on `/g/*`, `/guarantor/*` and `/app/return` in both switch states, and the gift and app hand-off pages say `noindex` in their metadata too. Because robots.txt also disallows `/g/`, a crawler never reads that noindex; a linked token address could still be listed by address alone, without its content.

## Search Console

Verifying `mesita.ai` and submitting `/sitemap.xml` is a console step on Pato's Google account.

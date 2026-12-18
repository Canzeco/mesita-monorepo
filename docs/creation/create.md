# Create

Create runs the whole pipeline: it turns a Google Place ID into a fully built Mesita place. One function, `createMinimalPlace` (`supabase/supabase/functions/_shared/places/create-place.ts`), refuses a dead or disallowed listing before any row exists (the only gates are the listing's kind and liveness: no minimum Google reviews or stars, Pato 2026-12-14, MESITA-6901), saves Google's facts, writes a quick first profile with one AI prompt, then starts the full build: the same Render run as [Rebuild](../enrichment/when-it-runs.md), steps 1–8 of [the ladder](../enrichment/ladder.md). The new place is **building** and no guest sees it until that build ends (Pato, 2026-12-14, MESITA-6926). There is no thin, half-built place on Mesita.

## The steps, in order

1. **Dedupe.** A Google Place ID Mesita already holds is refused 409 `place_already_exists` with the existing row; a held place that is paused or archived is refused 409 `place_not_listed`. A place still building counts as held, not as unlisted. An ID the place no longer has counts too ([its history](../places/data-model.md#the-google-id-and-its-history)). This happens before any money is spent. Most doors look the ID up first and simply open the existing place ([the doors](doors.md)).
2. **Google spine and liveness (step 1, Details).** One Google Place Details call (`fetchGoogleBasics`, one photo). A missing Google key is 500. Google reporting `CLOSED_PERMANENTLY` is refused 422 `place_permanently_closed`. `CLOSED_TEMPORARILY` and a silent Google pass. Then the dedupe runs once more on what Google answered: a newer ID for the one asked, or a listing that is [surely the same branch](../updation/fast-update.md#when-google-changes-the-id) as a held place whose own ID Google no longer knows (`placeHeldUnderOldId`). That place takes the new ID and is answered as already held. Two listings that are both alive on Google are two places. When Google or the database does not answer that check, the create stops with 503 `google_unreachable` rather than risk a second copy.
3. **The Map gate.** Discovery's place rules (`evaluatePlaceForMap`: the allowed Google types and the rating, review and popularity floors) judge the listing; an ineligible place gets 422 with the rule's code and the floor's number (`values`), so an app can write the refusal in the guest's language. A failed config read uses Discovery's defaults, never "allow". The three floors are 0 in production, so in practice only the type rule refuses.
4. **The category gate.** The main Google category must be switched on in Categories (`catalog_membership.enabled`), else 422 `category_not_on_mesita`. The switch **Allow places outside the allowed Google categories** (every app, off by default) skips both type gates; the place then lands on the `undefined` category. Floors still apply.
5. **Seed (step 0).** `savePlaceData` mints the `places` row (a trigger adds its 1:1 `place_google`, `place_foursquare`, `place_enrichment` and `place_settings` rows) with **state `building`** and `content_state = ready`. It dedupes again as a race guard. Google's types, rating fields and business status are stored at once. A paid add stamps `creation_payment_id`.
6. **First photo.** Google's first photo is mirrored into the `place-images` bucket. A failed mirror never fails the create.
7. **Details is stamped** done (`meta.via = 'create'`).
8. **The quick profile (step 7).** One batched OpenAI prompt over the thin Google signals (`_shared/places/create-door-profile.ts`) writes the Presentation, Mesita tags, families, zone and the Semantic Summary, and seeds `reservations_enabled` (Google's reservable flag, then a booking link, then the model's guess). It is the fallback a failed build publishes. Best effort: nothing here fails the create.
9. **Vectors (step 8)** for the quick profile, so even the fallback is searchable.
10. **The build.** `startEnrichment` with trigger `on_create` claims the place and hands it to Render. It is never held to the Firecrawl floor (one place) and a new place has no owner. It starts after the quick profile's writes, so the run's version stamp is taken from the finished quick profile and the build's commit lands.

The answer carries the place (`id`, `slug`, `name`, `state`: `building`, or `active` when the build could not start) and `enrichment: { photoCount, building }`.

## Building, then live

While building, the place is hidden from every guest read: guests see only `active` places (the RLS policy `places_select_public_visible` and `readPlaces(…, { guestVisible: true })`), so Discovery, Search, the Map, the place screen and the guest web skip it without a filter of their own. The person who added it waits on the add screen ("Building the profile…", about two minutes), which polls until the place is `active` ([the doors](doors.md), [the paid add](paid-add.md)).

Every way a build ends publishes the place (`publishBuiltPlace`, `_shared/enrich/publish.ts`):

- **the build lands**: the commit writes the full profile, stamps `enriched_at`, and the place turns `active`;
- **the build fails, or its commit is refused**: Render's stop turns the place `ready` and `active` with the quick profile. The failed run row counts toward the views' retry: the place's next view starts the build again ([view levels](../updation/view-levels.md));
- **the build never starts** (Render refuses, no Render key): Create publishes the quick profile at once and the answer says `active`;
- **the run dies** with no stop: the hourly sweep (`place_enrichment_unstick`) puts it `ready` and `active` after 6 hours.

A place is never left invisible: the worst case is the quick profile, live, with a retry on its next view.

## After the answer

Two things run in the background, past the response, and never fail the create:

- **Foursquare.** One branch match for the new place, when the Foursquare key is set ([review history and popularity](../updation/review-history-and-popularity.md)). It writes `place_foursquare`, never the row the build's stamp guards.
- **Visiting hours.** The Rush table is built now (one Google Popular Times run, else an AI estimate) ([Discovery](../discovery/README.md)).

When the build could not start, any Update whose **First after N views** is 0 runs instead (`_shared/places/updation-at-create.ts`); no Update runs mid-build.

## What a created place is

A built place is listed, shown on the Map and in Places like any other. **Enriched** means `place_enrichment.enriched_at` is set: a build completed. A place live on its quick profile (its build failed) is not Enriched until a view's retry lands. Completeness is [the meter](../enrichment/ladder-completeness-meter.md).

**Created is not owned.** No door writes a `place_members` row. An owner claims the place afterwards ([Verifications](../verifications/README.md)).

Nearby never creates a place, and a Google result in a list is not a profile: browsing, a card or a prefetch creates nothing.

The cost of one Create, quick profile and build together, is about US$0.31 at published vendor rates (Admin › Cost lists each line).

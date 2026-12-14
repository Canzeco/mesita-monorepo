# Create

Create is one synchronous function, `createMinimalPlace` (`supabase/supabase/functions/_shared/places/create-place.ts`), that turns a Google Place ID into a Mesita place. It refuses a dead or disallowed listing before any row exists (the only gates are the listing's kind and liveness: no minimum Google reviews or stars, Pato 2026-12-14, MESITA-6901), saves Google's facts, writes a short first profile with one AI prompt, embeds it for search, and returns. It runs ladder steps **0 · 1 · 7 · 8** of the nine-step ladder ([the ladder](../enrichment/ladder.md)) and never runs steps 2–6. The place it makes is shown, but not Enriched.

## The steps, in order

1. **Dedupe.** A Google Place ID Mesita already holds is refused 409 `place_already_exists` with the existing row; a held place that is paused or archived is refused 409 `place_not_listed`. This happens before any money is spent. Most doors look the ID up first and simply open the existing place ([the doors](doors.md)).
2. **Google spine and liveness (step 1, Details).** One Google Place Details call (`fetchGoogleBasics`, one photo). A missing Google key is 500. Google reporting `CLOSED_PERMANENTLY` is refused 422 `place_permanently_closed`. `CLOSED_TEMPORARILY` and a silent Google pass.
3. **The Map gate.** Discovery's place rules (`evaluatePlaceForMap`: the allowed Google types and the rating, review and popularity floors) judge the listing; an ineligible place gets 422 with the rule's code and the floor's number (`values`), so an app can write the refusal in the guest's language. A failed config read uses Discovery's defaults, never "allow". The three floors (`map.minRating`, `map.minReviews`, `map.minPopularity`) are 0 in production and no admin box edits them, so in practice only the type rule refuses.
4. **The Atlas gate.** The main Google category must be switched on in Atlas (`catalog_membership.enabled`), else 422 `category_not_on_mesita`. The switch **Allow places outside Atlas's Google categories** (every app, off by default) skips both type gates; the place then lands on the `undefined` category. Floors still apply.
5. **Seed (step 0).** `savePlaceData` mints the `places` row (a trigger adds its 1:1 `place_google`, `place_foursquare`, `place_enrichment` and `place_settings` rows) with `content_state = ready` and `enriched_at` null. It dedupes again as a race guard. `google_source_types` stores Google's types, primary first; the taxonomy trigger derives `google_types` and the shown category. Google's rating fields (`google_found`, stars, review count) are stored at once, so a new place shows its stars. `business_state` stores Google's status with its time. A paid add stamps `creation_payment_id`.
6. **First photo.** Google's first photo is mirrored into the `place-images` bucket so the place has a thumbnail. A failed mirror leaves the place without a photo and never fails the create.
7. **Details is stamped** done (`meta.via = 'create'`). Seed is never stamped: the row existing is the seed.
8. **The door description (step 7).** One batched OpenAI prompt over the thin Google signals (`_shared/places/create-door-profile.ts`) writes the Presentation, Mesita tags, Mesita families, the Mesita zone and the Semantic Summary. It infers no name: the place's name is Google's. `reservations_enabled` is seeded from Google's reservable flag, then a booking link, then the model's guess (`decideReservations`). Best effort: nothing here fails the create.
9. **Vectors (step 8).** The Semantic Summary is embedded in the same call, so the place is searchable from birth.

The answer carries the place (`id`, `slug`, `name`, `state`) and an `enrichment` block: `photoCount` and `enrichmentTriggered` (true when Create started a Deep Enrich, below).

## After the answer

Three things run in the background, past the response, and never fail the create:

- **Foursquare.** One branch match for the new place, when the Foursquare key is set ([review history and popularity](../updation/review-history-and-popularity.md)).
- **Updation at create.** Any Updation level whose **First after N views** is 0 runs now (`_shared/places/updation-at-create.ts`); a Deep Enrich started here carries the trigger `on_create` ([view levels](../updation/view-levels.md)).
- **Visiting hours.** The Rush table is built now (one Google Popular Times run, else an AI estimate), unless a Deep Update at create builds it itself ([Discovery](../discovery/README.md)).

## What a created place is

A created place is listed, shown on the Map (gray, "Basic Mesita profile") and in Places like any other; Discovery has no ready gate. On Single Place › Find its note reads "Created · not enriched". Its completeness high-water reads **1**: Create stamps steps 1, 7 and 8, but 2–6 are a gap ([the completeness meter](../enrichment/ladder-completeness-meter.md)).

**Enriched** means `place_enrichment.enriched_at` is set: an Enrich run completed. It is never `content_state` and never the high-water. `ready` only means the profile can be shown. Create never sets `enriched_at`.

**Created is not owned.** No door writes a `place_members` row. An owner claims the place afterwards ([Verifications](../verifications/README.md)).

Nearby never creates a place, and a Google result in a list is not a profile: browsing, a card or a prefetch creates nothing.

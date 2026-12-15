# Fast Update

Fast Update (code and older screens: Update, Google Update) re-reads one place's Google listing and writes Google's facts back. It is one Google Place Details call, cheap, and it runs on every place, owned or not. It never touches the gallery, the review list or Mesita's own words, never blanks a filled field and never overrides a person's pinned edit. Its one function is `runGooglePlaceUpdate` in `supabase/supabase/functions/_shared/places/admin-google-place-update.ts`.

## Who runs it

- **Admin, many places:** Multiple Places › Mesita Edit › Fast Update → `admin-place-google-update`.
- **Admin, one place:** the place's staff-only Special actions card (web-business `SpecialActionsCard.tsx` on the place page's Admin tab, which admin Single Place opens; the phone's Business admin) → `business-place-google-update`.
- **Views:** a new guest view landing on the level's schedule runs it in the background after the `viewed` answer (`consumer-activity-track`, [view levels](view-levels.md)).
- **At create**, when its First after N views is 0. Then it does not call Google again: the Details read that made the place already is an observation, so it stamps `source_sync.lastGoogleUpdateAt` (`lastGoogleUpdateVia: create`) and writes the review snapshot from it. Only a failed stamp falls back to a real Fast Update.

Both admin EFs share one body, `_shared/places/google-update-handler.ts`: super-admin only (`requireAdminRequest`), body `{ placeId }`, and one `update` row in `admin_operator_events` per outcome. The answer is `{ ok, placeId, updatedAt, pinned, businessStatus }`; `pinned` lists the fields a pin kept.

## Refusals

404 when the place does not exist; 400 `no_google_id` when it has no Google Place ID; 409 `enriching` while a Rebuild run holds it (`places.content_status` is `generating`); 503 `no_key` when the Google key is unset; Google's own error otherwise.

## What it writes

From the Details response (`googleBasicsToUpdatePatch`): `google_name`, `price_level`, `lat`/`lng`, `address`, `city`, `timezone`, `closes_at`, `hours`, `phone`, Google's summary (`pitch`, `story`), the links Google lists (`website_url`, `instagram_url`, `facebook_url`, `whatsapp_url`, `opentable_url`, `uber_eats_url`, `google_maps_url`), `google_stars_overall`, `google_review_count`, `google_tags` and `google_source_types`. A known Google status (`OPERATIONAL`, `CLOSED_TEMPORARILY`, `CLOSED_PERMANENTLY`) is stored in `places.business_status` with its time (`business_state` and `business_state_at` in the patch). From `google_source_types` the taxonomy trigger derives the Google categories and the shown category; `places.name` follows `google_name` by trigger. Each run stamps `source_sync.lastGoogleUpdateAt` and `lastGoogleUpdateVia` (the caller's name).

**The write rule, `keepFilledAndPinned`.** An empty value (null, blank, an empty list) never blanks a filled column: a Google listing with no Instagram leaves the one Enrich found. A field with a live pin is kept ([triggers and pins](../enrichment/triggers-and-pins.md)): an admin's pin lasts 90 days, a place team's own edit never expires.

**Newest wins.** Before writing, it re-reads the stamp. A slower request that finishes after a newer one does not overwrite the place row, but it still records its review snapshot.

**The review snapshot.** A Fast Update that writes a review count also stores one row in `google_review_observations` ([review history](review-history-and-popularity.md)).

## What it never writes

`GOOGLE_UPDATE_FORBIDDEN_COLUMNS`, enforced by `assertGoogleUpdatePatchSafe`: `photos` (it asks Google for no photo; the gallery is Enrich's on an unowned place and the owner's on an owned one), `name`, `description`, `enriched_at`, `embedding`, `embedding_source_text`, `google_types`, `category`, `category_label`, `family_keys` and `zone`. It never writes the review list (`google_reviews`, which is Enrich's and Deep Update's: Google's Details carry only 5 reviews), never writes Action States, and never starts an Enrich.

Enrich and Fast Update are two backends on purpose: they share no code, so a change to one's Google mapping does not reach the other.

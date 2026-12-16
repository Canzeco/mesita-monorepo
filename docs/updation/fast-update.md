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

## When Google changes the ID

Google may change a listing's Place ID. The place stays the same Mesita place: only its link to Google moves, and [the old ID is kept](../atlas/data-model.md#the-google-id-and-its-history). Every Fast Update checks it:

- **Google answers another ID for the one asked.** It is the same listing: the ID changes at once and the update goes on.
- **Google no longer knows the ID** (404, or 400 naming the Place ID). Mesita searches Google for the place's name and address near its point. When exactly one open listing is surely the same branch (`surelySamePlace` in `_shared/places/same-place.ts`), the ID changes and the update goes on. Surely means within 150 m, nothing known on both sides disagrees, and two of the name, the street line with its number and the phone are known on both and equal: a missing fact is never agreement. With none or several, the place is marked `gone`, nothing is written, and the answer is `google_id_gone`. Guest views search a `gone` or `taken` place again at most every 30 days; staff and the daily check search every time they run it.
- **Google says the business moved** (`movedPlaceId`). The ID never changes by itself, because the business may have changed hands or address: the place is marked `moved` with the new ID, and the update goes on under the old one.
- **The new ID already belongs to another Mesita place.** The place is marked `taken` and nothing is written (409 `google_id_taken`). Two places are never merged.

A marked place waits for staff in Admin › [Logs](../admins/system-and-activity.md#logs), and its Admin tab's [Google ID card](../business-app/admin.md#google-id) sets the right one. A failure of Google or the database decides nothing.

**The daily check.** Fast Update runs only on places someone views, so `cron-google-ids-check` (pg_cron `check-google-ids`, 09:35 UTC; kill switch `select cron.unschedule('check-google-ids')`) asks Google for the ID alone, a free read, on up to 200 places a day whose ID nobody confirmed in six months. A lost or changed one runs a Fast Update. `gone` places are searched again every 30 days; `moved` and `taken` wait for a person; closed and deleted places are skipped.

## What it writes

From the Details response (`googleBasicsToUpdatePatch`): `google_name`, `price_level`, `lat`/`lng`, `address`, `city`, `timezone`, `closes_at`, `hours`, `phone`, Google's summary (`pitch`, `story`), the links Google lists (`website_url`, `instagram_url`, `facebook_url`, `whatsapp_url`, `opentable_url`, `uber_eats_url`, `google_maps_url`), `google_stars_overall`, `google_review_count`, `google_tags` and `google_source_types`. A known Google status (`OPERATIONAL`, `CLOSED_TEMPORARILY`, `CLOSED_PERMANENTLY`) is stored in `places.business_status` with its time (`business_state` and `business_state_at` in the patch). From `google_source_types` the taxonomy trigger derives the Google categories and the shown category; `places.name` follows `google_name` by trigger. Each run stamps `source_sync.lastGoogleUpdateAt` and `lastGoogleUpdateVia` (the caller's name).

**The write rule, `keepFilledAndPinned`.** An empty value (null, blank, an empty list) never blanks a filled column: a Google listing with no Instagram leaves the one Enrich found. A field with a live pin is kept ([triggers and pins](../enrichment/triggers-and-pins.md)): an admin's pin lasts 90 days, a place team's own edit never expires.

**Newest wins.** Before writing, it re-reads the stamp. A slower request that finishes after a newer one does not overwrite the place row, but it still records its review snapshot.

**The review snapshot.** A Fast Update that writes a review count also stores one row in `google_review_observations` ([review history](review-history-and-popularity.md)).

## What it never writes

`GOOGLE_UPDATE_FORBIDDEN_COLUMNS`, enforced by `assertGoogleUpdatePatchSafe`: `photos` (it asks Google for no photo; the gallery is Enrich's on an unowned place and the owner's on an owned one), `name`, `description`, `enriched_at`, `embedding`, `embedding_source_text`, `google_types`, `category`, `category_label`, `family_keys` and `zone`. It never writes the review list (`google_reviews`, which is Enrich's and Deep Update's: Google's Details carry only 5 reviews), never writes Action States, and never starts an Enrich.

Enrich and Fast Update are two backends on purpose: they share no code, so a change to one's Google mapping does not reach the other.

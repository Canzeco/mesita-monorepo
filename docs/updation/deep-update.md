# Deep Update

Deep Update (code and older screens: Update Reviews, the Reviews Sync) re-scrapes the numbers that move between Enrich runs: Google's stars and review count, the 100 newest Google reviews, the Instagram and Facebook follower counts, Foursquare popularity and the Visiting hours (Rush) table. It runs on every place, owned or not, costs one paid Apify scrape per place, and writes its patch at once. It never touches photos, Mesita's words or `enriched_at`. Its one function is `runReviewsUpdate` in `supabase/supabase/functions/_shared/places/reviews-update.ts`.

## What it does, in order

1. Reads the place. A missing place is 404; a deleted (archived) place is refused 409 and never sent to the paid calls.
2. **The Sync** (`runPlaceSync`, `_shared/enrich/place-sync-run.ts`) on the place's saved Google Place ID, Instagram link and Facebook link:
   - Google stars and review count (the shared verifier, `_shared/enrich/review-sources.ts`);
   - the newest 100 Google reviews into `google_reviews`, by Apify `compass~crawler-google-places` (Google's own API returns at most 5);
   - Instagram and Facebook followers. **Found follows the last check** (`_shared/enrich/place-sync.ts`): an answer stores found = true and the new count; a failure stores false and keeps the last count, so a timeout never blanks a real number; a place with no link reads `no_link`, its flag off and any old count kept.
3. Writes the whole patch to the place in one write.
4. **Foursquare.** A linked place refreshes its popularity; an unlinked one tries one branch match ([review history and popularity](review-history-and-popularity.md)). A failure keeps the previous score and never fails the update.
5. **Visiting hours.** Rebuilds the Rush table from the Google scrape's Popular Times, else an AI estimate ([Discovery](../discovery/README.md)). Never fails the update.

It writes no `google_review_observations` row: the review history is Fast Update's alone.

This Sync is the same one Deep Enrich runs at its steps 4 and 5 (`internal-enricher-sources-sync`), where it rides the run's one write instead ([Enrich 1–8](../enrichment/ladder-enrich.md)).

## Who runs it

- **Admin, many places:** Multiple Places › Mesita Edit › Deep Update → `admin-place-reviews-update` (super-admin, body `{ placeId }`, one `update` operator event with `kind: reviews`; answers `{ ok, placeId, lastSyncedAt }`).
- **Admin, one place:** the place's staff-only Special actions card and the phone's Business admin → `admin-place-reviews-reload` with `source: "sync"`. It answers the new numbers, found flags and each source's status.
- **Views:** a new guest view landing on the level's schedule runs it in the background (`consumer-activity-track`, [view levels](view-levels.md)).
- **At create**, when its First after N views is 0.
- **After a link change.** A save through `business-place-update` that changes the Instagram or Facebook link runs it in the background after the save answers, at most once per place in ten minutes. The save itself verifies nothing; the found flags and counts change only here or in the next Enrich.
- **A batch run by an agent:** `internal-places-deep-update` (internal, service-role) walks places by id, 4 at a time by default and 8 at most (`after`, `limit`, answer `next`). `rushOnly: true` rebuilds only the Rush table; `measure: "google" | "model"` times one Rush method and writes nothing.

## One source at a time

`admin-place-reviews-reload` also reloads a single source (`_shared/places/reviews-reload.ts`): `google` (stars and count, `google_found`), `google_reviews` (the review list only), `instagram` or `facebook` (followers and found). Stars and the list are separate clicks; only `sync` writes both. Unlike the Sync, a single-source technical failure stores found = false and nulls that source's numbers. No link is 400 and writes nothing; a failed list scrape writes nothing.

## Where the numbers show

The found flags feed Links Found and Mesita Search's columns; nothing gates on them. Follower counts never count toward Enriched. A person cannot type these numbers: `business-place-update` refuses them 400 `reviews_owned` ("… is updated by Sync").

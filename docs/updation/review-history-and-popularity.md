# Google review history and Foursquare popularity

Two signals Discovery ranks with are kept by Updation: a dated history of each place's Google review count, written only by Fast Update, and a Foursquare popularity score, written at create and by Deep Update. Both are stored facts, never computed on the fly from a vendor, so Discovery, Fast Update and the profile page never call Foursquare and nothing polls Google. How Discovery uses them is [Discovery](../discovery/README.md).

## Google review history

A Fast Update that writes a Google review count stores one snapshot in `google_review_observations`: the Mesita place id, the Google Place ID used for that fetch, the observation time, the review count, and the stars when Google sent them (`reviewSnapshotFromPatch`, `writeReviewObservation` in `_shared/places/admin-google-place-update.ts`). The primary key is `(place_id, observed_at)` and the count is never negative.

- A fresh count of zero counts. The same count on a later fetch is a second snapshot, meaning no new reviews over that interval.
- A missing count, a failed fetch, or a count a pin kept stores nothing.
- Saving the same observation again adds no row.
- A slower request that finishes after a newer one still keeps its snapshot, but does not overwrite the newer place row.
- Discovery compares only snapshots taken under the place's current Google Place ID. When [Google changes the ID](fast-update.md#when-google-changes-the-id) the history starts again, because the new listing's count may not continue the old one; until then the place is scored on its lifetime reviews.
- A Fast Update at create stores the snapshot from Create's own Details read.

Deep Update and Enrich do not write these rows. A place that is never Fast-Updated can go months with no new snapshot, and Discovery then scores it on its lifetime reviews only. That is why the Updation page's FAQ says Fast Update matters for ranking.

## Foursquare popularity

`_shared/enrich/foursquare-places.ts` keeps one Foursquare link per place, in `place_foursquare`:

- **At create**, one branch match runs after the place is saved, without holding the response, once the place has a name and a location.
- **Deep Update** matches a place that is still unlinked, by name, coordinates and street number. Two plausible branches close together stay unmatched and are tried again on the next Deep Update. A linked place reuses its id and fetches only popularity.

Stored: the Foursquare place id, the canonical venue link (`https://foursquare.com/v/<id>`), the raw 0–1 popularity (null when unavailable) and the time of the last successful score. A failed refresh keeps the last successful score and never writes 0 over it. The secret is `FOURSQUARE_KEY`, with `FOURSQUARE_SERVICE_KEY` and `FSQ_SERVICE_KEY` read only as fallbacks; when none is set the lookup is skipped and a stored score is left alone. Discovery multiplies Google popularity by a boost from the stored score.

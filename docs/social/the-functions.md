# The functions

Likes and views are three Edge Functions, one job each. All live under `supabase/supabase/functions/`; their shared code is `_shared/social/`. How an Edge Function is served and deployed in general is in [Functions](../functions/README.md).

## The Edge Functions

- **`consumer-activity-track`** — records an event. Body `{ kind, place_id, on?, quiet?, anonymous_id? }`, `kind` `saved` or `viewed`. `on: false` takes a like back. `quiet` is only for backfilled likes. Signed out, only `viewed` is accepted, with the device's `anonymous_id`; a signed-out like is 401 `sign_in_required`. Refuses `went` and a Google-only `g:` id (400); an unknown place is 404. Ignores `lat` / `lng`. Answers `{ ok, kind, on, enriching? }`, where `enriching` tells an open profile that this view started an Enrich. Code: `activity-record.ts`. See [The two events](the-two-events.md).
- **`consumer-impressions-record`** — the place cards a guest or visitor saw: `{ source, place_ids }`, `source` `home`, `search`, `memo` or `social` (only phones not yet updated send the last), the first 50 ids. Open to a signed-out caller; the test guest counts nothing. It answers `{ ok: true }` even past its limit. Code: `impressions.ts`. See [Views](the-two-events.md#views-the-card-was-on-the-screen).
- **`consumer-saved-places-list`** — the guest's own likes, members only. Body `{}` → `{ ids, places, truncated }`, newest first, at most 100. Used by Me › Liked and every heart's state.

`consumer-catalog-list` (Home) and `consumer-places-list` (the map) send no likers: no name, no face, no total (`list-catalog-contract.test.ts`).

## The three empty answers

Phones installed before Social was removed still call these, and there is no way to force an update. Each answers the shape those builds read, with nobody in it, and reads no table:

| Function | Answer | What an old phone shows |
| --- | --- | --- |
| `consumer-activity-list` | `{ ok, viewer, items: [], next: null }` | "No activity yet" |
| `consumer-person-get` | `{ ok, person: null, items: [] }`, or `{ ok, places: [] }` to `fill` | "This profile isn't available" |
| `consumer-person-report` | 404 | "Couldn't send that" |

`consumer-person-block` is deleted: no build had a Block button since December 2026. Delete the three when the oldest installed build is newer than MESITA-8234.

## The shared code

In `supabase/supabase/functions/_shared/social/`:

- `place-activity.ts` — the two kinds, the Mesita-place check, and a member as Mesita Business draws them (`toPerson`).
- `place-activity-read.ts` — place cards for guest-visible places (`readCards`).
- `social-level.ts` — the privacy rule in TypeScript ([Privacy levels](privacy-levels.md)).
- `activity-record.ts`, `impressions.ts` — the bodies of the functions above.
- `place-activity-stats.ts` — a place's views, opens and likes: the place detail shows Mesita Views and Mesita Likes, Admin's place search shows opens and likes.

The `instagram-*` and `share-*` files in the same folder belong to [Consumers](../consumers/README.md) (Instagram on the account) and to place sharing.

## The apps

- **Phone:** the heart at `features/place/screens/place-screen.tsx`, Me › Liked at `features/discovery/screens/saved-screen.tsx`, both under `apps/mobile/shared/src/`. Old links to Social open Home (`features/auth/links.ts`).
- **Guest web:** opening a Mesita place records a signed-out open (`components/guest/place/track.ts`): `consumer-activity-track` with `kind: "viewed"` and the browser's own visitor id as `anonymous_id`, fire-and-forget. The Like tile writes nothing; it opens the Get the app sheet (`openAppDialog("like")`).

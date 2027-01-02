# The functions

Social is six Edge Functions, one job each, plus the Home catalog function that carries the likes preview. All live under `supabase/supabase/functions/`; their shared code is `_shared/social/`. How an Edge Function is served and deployed in general is in [Functions](../functions/README.md).

## The Edge Functions

- **`consumer-activity-track`** — records an event. Body `{ kind, place_id, on?, quiet?, anonymous_id? }`, `kind` `saved` or `viewed`. `on: false` takes a like back. `quiet` is only for backfilled likes. Signed out, only `viewed` is accepted, with the device's `anonymous_id`; a signed-out like is 401 `sign_in_required`. Refuses `went` and a Google-only `g:` id (400); an unknown place is 404. Ignores `lat` / `lng`. Answers `{ ok, kind, on, enriching? }`, where `enriching` tells an open profile that this view started an Enrich. Code: `activity-record.ts`. See [The two events](the-two-events.md).
- **`consumer-impressions-record`** — the place cards a guest or visitor saw: `{ source, place_ids }`, `source` `home`, `search` or `social` (`memo`, the removed chat, is still taken and its past views still read), the first 50 ids. Open to a signed-out caller; the test guest counts nothing. It answers `{ ok: true }` even past its limit. Code: `impressions.ts`. See [Views](the-two-events.md#views-the-card-was-on-the-screen).
- **`consumer-activity-list`** — one page of the feed. Body `{ lat?, lng?, before?, place_id?, shown? }` → `{ viewer, items, next, blocked? }`. `viewer` is `member` or `anonymous`. Each item is `{ placeId, kind, at, person, distanceKm, place }`, with `distanceKm` the guest's distance to the place. On [a private like](privacy-levels.md#a-private-like) `person` is `{ name: "A private user", private: true }`, every other field empty, and `at` its day. `next` is a sealed cursor, null at the end; send it back as `before` (a cursor that does not open is 400 for a member). With `place_id` it is that place's own list, with no circle and no cap. `blocked` (`private`, `minor`, `no_birth_year`) comes with no items. Open to signed-out callers, who get every person as "Guest" and every time rounded to its day. Code: `activity-feed.ts`, `activity-cursor.ts`. See [The feed](the-feed.md).
- **`consumer-person-get`** — the person card, members only. Body `{ place_id, kind, at, first? }` of one feed event → `{ person, items }`: the member and their every event; with `first`, only the first `first` places of each verb carry a card (at most 24). Body `{ fill: [place ids] }`, at most 24 → `{ places }`, the next cards. A deleted, Private or blocked member, or a Private viewer, gets `person: null`. Code: `person-card.ts`. See [The person card](person-card.md).
- **`consumer-person-block`** — members only. Body `{ place_id, kind, at }`. 404 when no event matches; 400 for a bad `place_id`, `kind` or `at`, and for yourself; 500 when the lookup fails.
- **`consumer-person-report`** — members only. Body `{ place_id, kind, at, reason, note? }`. Error codes `reason`, `note_required`, `note`, `yourself` (400) and `too_many_reports` (429). See [Block and report](block-and-report.md).
- **`consumer-saved-places-list`** — the guest's likes, members only. Body `{}` → `{ ids, places, truncated }`, newest first, at most 100. Used by Me › Liked and every heart's state.

**`consumer-catalog-list`**, Home's catalog, carries the likes preview as each place's `likes`, through `place_recent_likers` (`place-likers.ts`). It is open to everyone; a valid session only adds the block filter. **`consumer-places-list`**, the map's, does the same for a signed-in member only. See [The likes preview on place cards](likes-preview-on-home.md).

## The shared code

In `supabase/supabase/functions/_shared/social/`:

- `place-activity.ts` — the two kinds, the Mesita-place check, the person shape (`toPerson`, `anonymousPerson`), one event per row (`feedEvents`), a private like (`privateEvent`), day-rounding (`coarseAt`).
- `place-activity-read.ts` — the reads every Social function shares: place cards for guest-visible places (`readCards`), the viewer's standing (`readViewer`), and the Verified mark (`withInstagramProof`).
- `social-level.ts` — the privacy rule in TypeScript ([Privacy levels](privacy-levels.md)).
- `social-blocks.ts`, `social-subject.ts` — blocks both ways, and finding the member behind an event.
- `activity-record.ts`, `activity-feed.ts`, `activity-cursor.ts`, `person-card.ts`, `place-likers.ts` — the bodies of the functions above.
- `place-activity-stats.ts` — a place's views, opens and likes: the place detail shows Mesita Views and Mesita Likes, Admin's place search shows opens and likes.

The `instagram-*` and `share-*` files in the same folder belong to [Consumers](../consumers/README.md) (Instagram on the account) and to place sharing.

## The apps

- **Phone:** `apps/mobile/shared/src/features/social/` (`api.ts`, `new-posts.ts`, `history.ts`, screens `feed-screen.tsx`, `person-screen.tsx`, `report-screen.tsx`), routes under `src/app/social/`, the place's tab at `features/place/screens/social.tsx`, who likes a place at `features/discovery/components/likes-head.tsx`, Me › Liked at `features/discovery/screens/saved-screen.tsx`.
- **Guest web:** `apps/web-landing/src/lib/api/activity.ts` and `components/guest/home/Social*.tsx` ([Social on the guest web](guest-web.md)).

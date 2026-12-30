# Where the data lives

Social's data is a handful of Postgres tables that only Edge Functions can read or write (RLS on, no policies, client roles hold nothing), plus SQL readers that only the service role may call. The two event tables hold what members did; two derived tables keep the likes total and the likes preview fast; two more hold blocks and reports. Privacy is never stored as a result: every reader applies the rule at read time ([Privacy levels](privacy-levels.md)).

## The event tables

- **`place_activity`** — one row per member, place and kind (primary key `consumer_id, place_id, kind`). It holds each like (`saved`) and each member's latest view (`viewed`, its time moved forward on every open). `quiet` marks a like backfilled from before Social; every Social reader skips quiet rows. The `kind` CHECK still allows `went`, which nothing writes. No location column: where an event happened is not stored.
- **`place_events`** — the log, never overwritten. A trigger on `place_activity` (`place_activity_to_events`) adds a row for every member's open and every new like, and removes the like rows when a like is taken back; quiet likes are not logged. A signed-out view is written straight here with no member (`consumer_id` null) and an optional `anonymous_id`. Shares (`shared`) land here too, from `place_shares`. The feed and the person card read **views** from this table, which is why every open is its own feed event; **likes** they read from `place_activity`. Mesita Business's Opens and Admin's place search read it as well.
- **`place_impressions`** — how many times a place's card was on a screen: one row per place, hour and `source`, only a count. The screens call it **Views**; the code says impressions because `views` already meant an open. Written by `place_impressions_add`; read by `place_impressions_sources` (the count per screen, whose sum is a place's Views, in Mesita Business and on the place's Stats card) and `place_impressions_days` (the chart).
- **`place_shares`** — one row per member and place: the member shared the place or copied its link. A repeat only moves `shared_at`. Written by `consumer-place-share-track`, which refuses a place that is not listed; Mesita Business shows the count as Shares.

## The likes total

**`place_like_counts`** (`place_id`, `likes`, `updated_at`; no row means zero) holds each place's number of **shown** likes: kind `saved`, not quiet, by a member who is not deleted and not Private. That rule is written once, as `place_like_shown(consumers)`.

- A trigger on `place_activity` moves a place's count by one on a like, an unlike, or a like turned quiet or loud; a view or a repeated like touches nothing.
- Triggers on `consumers` move the count of every place a member liked when the account is closed, reopened, made Private or Public, or hard-deleted.
- **Daily repair:** `place_like_counts_recount()` rebuilds every count from the rows. pg_cron runs it every day at 10:10 UTC, 04:10 in Mexico City (job `place-like-counts-recount`), because a member becomes an adult by the year alone, with no write to trigger on. It locks `consumers`, then `place_activity`; if it cannot get a lock within 3 seconds it stops with a lock timeout (55P03) and changes nothing, so likes, sign-ups and profile saves never wait behind it long. The next run, or `select public.place_like_counts_recount()` by hand, repairs the counts. Any transaction that writes both tables takes `consumers` first.

## The likes preview

**`place_like_preview`** holds one row per place: its three newest shown likers in order (`consumer_ids`), when each liked (`liked_ats`), and when the row was computed. They are the newest three. A trigger on `place_activity` recomputes a place's row when a like there changes. `internal.place_like_preview_refresh_stale` recomputes requested rows older than 15 minutes, skipping a row another session is refreshing instead of waiting.

**`place_recent_likers(p_place_ids, p_limit, p_viewer)`** is the read: for up to 100 places, refresh stale rows, then return at most three faces per place with photo, sex, birth year and initials, the lead's first name on the first row only, and the total from `place_like_counts`. It applies `place_like_shown` again on every read, and with `p_viewer` it drops members blocked either way. `_shared/social/place-likers.ts` turns that into the wire shape `likes: { total, faces: [{ avatarUrl, sex, age, initials }], lead: { name } | null }`. No id, no last name and no follower count leave the server. What the card draws is [The likes preview on Home](likes-preview-on-home.md).

## Blocks and reports

- **`social_blocks`** — (`consumer_id`, `blocked_id`), primary key on the pair, a CHECK that nobody blocks themselves. Read both ways.
- **`reports`**, category `person_reported` — reporter (`consumer_id`), reported member (`reported_id`), `reason` (`harassment`, `spam`, `inappropriate`, `other`), an optional `note` (up to 500 characters from Social), and a unique index so one guest has one open report of one member for one reason. The table holds every report Mesita gets ([Reports](../admins/reports.md)).

See [Block and report](block-and-report.md).

## Instagram facts Social reads

From `consumer_instagram`: `instagram_handle`; `instagram_verified_at`, the time the handle was saved (a handle is never stored without it); `instagram_proved_at`, the DM proof; `instagram_handle_shown`; and the optional `instagram_followers_count`, stored only together with `instagram_synced_at` (CHECK `consumer_instagram_follower_stamp_check`) and cleared when the handle changes. Nothing reads Instagram, so a new handle has no count, and nothing in Social reads the counts already stored. From `consumers`: `first_name`, `last_name` (initials only), `avatar_url`, `sex`, `birth_year`, `social_private`, `is_test_guest`, `deleted_at`. Ownership of these columns is in [Consumers](../consumers/README.md).

## The SQL readers

All are `security definer`, callable only by the service role, and leave out deleted accounts and, but for [private likes](privacy-levels.md#a-private-like), Private members.

- **`social_feed_page`** — the feed, all places: views from `place_events`, non-quiet likes from `place_activity`, newest first, each day's private likes after its public events, paged strictly after a given row. It returns the first name, birth year and sex for everyone Public, and the photo, handle and follower count only at the `instagram` level. A private like comes with `private` true, every identity column null and `created_at` cut to its day, and only once that day is over. `cursor_id` and `cursor_at` are the real row, only for the sealed cursor.
- **`social_place_page`** — the same rows in the same order for one place's Social tab.
- **How they stay cheap:** one read a page. Each walks an index in the feed's order (`place_events_viewed_recent_idx`, `place_activity_recent_idx`; for a place, `place_events_place_idx`, `place_activity_place_idx`), looks each member up by key for the privacy level, and stops at the page size. `place_activity_feed`, the read before them, is called by nothing and waits for its drop.
- **`place_activity_history_by`** — the person card: the member behind one event, then their every view and like.

## What a person looks like on the wire

The feed and the person card send each person as `name` (the first name; without one, "Guest" for a member with a birth year, which every shown member has), `sex` and `age` (only for a surely-adult member, for the face), `avatarUrl`, `handle` (lowercase, no @; null without a shown handle), `handleLocked`, `instagramVerified`, and `followers`, `plan`, `instagram` and `isYou`, which the apps do not draw. Shaping is `toPerson` and `anonymousPerson` in `_shared/social/place-activity.ts`. Never the member's id, never the birth year.

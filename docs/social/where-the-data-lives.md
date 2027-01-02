# Where the data lives

Likes and views are a handful of Postgres tables that only Edge Functions can read or write (RLS on, no policies, client roles hold nothing), plus SQL readers that only the service role may call. Two event tables hold what members did; one derived table keeps the likes total fast. Privacy is never stored as a result: every reader applies the rule at read time ([Privacy levels](privacy-levels.md)).

## The event tables

- **`place_activity`** — one row per member, place and kind (primary key `consumer_id, place_id, kind`). It holds each like (`saved`) and each member's latest view (`viewed`, its time moved forward on every open). `quiet` marks a like backfilled from before likes were counted; only the guest's own list reads it. The `kind` CHECK still allows `went`, which nothing writes. No location column: where an event happened is not stored.
- **`place_events`** — the log, never overwritten. A trigger on `place_activity` (`place_activity_to_events`) adds a row for every member's open and every new like, and removes the like rows when a like is taken back; quiet likes are not logged. A signed-out view is written straight here with no member (`consumer_id` null) and an optional `anonymous_id`. Shares (`shared`) land here too, from `place_shares`. Mesita Business's Opens and Admin's place search read it.
- **`place_impressions`** — how many times a place's card was on a screen: one row per place, hour and `source`, only a count. The screens call it **Views**; the code says impressions because `views` already meant an open. Written by `place_impressions_add`; read by `place_impressions_sources` (the count per screen, whose sum is a place's Views, in Mesita Business and on the place's Stats card) and `place_impressions_days` (the chart).
- **`place_shares`** — one row per member and place: the member shared the place or copied its link. A repeat only moves `shared_at`. Written by `consumer-place-share-track`, which refuses a place that is not listed; Mesita Business shows the count as Shares.

## The likes total

**`place_like_counts`** (`place_id`, `likes`, `updated_at`; no row means zero) holds each place's number of **shown** likes: kind `saved`, not quiet, by a member who is not deleted and not Private. That rule is written once, as `place_like_shown(consumers)`.

- A trigger on `place_activity` moves a place's count by one on a like, an unlike, or a like turned quiet or loud; a view or a repeated like touches nothing.
- Triggers on `consumers` move the count of every place a member liked when the account is closed, reopened, made Private or Public, or hard-deleted.
- **Daily repair:** `place_like_counts_recount()` rebuilds every count from the rows. pg_cron runs it every day at 10:10 UTC, 04:10 in Mexico City (job `place-like-counts-recount`), because a member becomes an adult by the year alone, with no write to trigger on. It locks `consumers`, then `place_activity`; if it cannot get a lock within 3 seconds it stops with a lock timeout (55P03) and changes nothing, so likes, sign-ups and profile saves never wait behind it long. The next run, or `select public.place_like_counts_recount()` by hand, repairs the counts. Any transaction that writes both tables takes `consumers` first.

## Kept, and read by no guest

Removing Social deleted no row, table, column or SQL function (MESITA-8234). Whether to ever delete them is Pato's to decide. [Social](../future/social.md) says what each did.

- **`place_like_preview`** (each place's three newest likers) is still kept current by its trigger. Nothing reads it, nor `place_recent_likers`.
- **`social_blocks`** holds who blocked whom. Nothing reads or writes it; closing an account still deletes its rows.
- **`reports`**, category `person_reported`: reports already sent stay readable in Admin › [Reports](../admins/reports.md). No new one can be sent.
- **The feed's SQL:** `social_feed_page`, `social_place_page`, `place_activity_history_by`, and `app_config.social_private_likes_since`. No Edge Function calls them.
- **`place_activity_to_feed`**, the trigger that announced a like on `feed:all`, is dropped ([The feed topic](../realtime/topics.md#the-feed-topic-feedall)).

## Instagram facts on the same rows

From `consumer_instagram`: `instagram_handle`; `instagram_verified_at`, the time the handle was saved (a handle is never stored without it); `instagram_proved_at`, the DM proof; `instagram_handle_shown`; and the optional `instagram_followers_count`, stored only together with `instagram_synced_at` (CHECK `consumer_instagram_follower_stamp_check`) and cleared when the handle changes. Nothing reads Instagram, so a new handle has no count. Ownership of these columns is in [Consumers](../consumers/README.md).

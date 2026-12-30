# The two events

Social has exactly two events: **liked** (stored as kind `saved`) and **viewed**. A like is one row per member and place that the member can take back; a view is written every time a member opens a place's profile. On screens that count for a place, a `viewed` event is an **Open** (Pato, 2026-12-19, MESITA-7470, named Clicks then; Opens since 2026-12-21, MESITA-7640); the stored kind, the tables and the addresses keep `viewed`. **Views** means something else, [below](#views-the-card-was-on-the-screen). Both events happen only on Mesita places, both are written by `consumer-activity-track`, and nothing else is recorded: there is no "I went".

## Liked

- **What makes it:** the heart, the Like tile on the place profile ([On the place profile](on-the-place-profile.md)). The app shows the change at once, puts it back if the write fails, then reads the guest's likes again.
- **Taking it back:** tapping Liked asks for confirmation, then deletes the row (`on: false`) and says so in a toast.
- **One per member and place.** Liking a place already liked moves nothing: the like keeps its first time, so re-liking never pushes it back to the top of the feed.
- **Signed out:** a like is refused (401 `sign_in_required`). The app asks the visitor to sign in first and finishes the like after.
- **The guest's own list:** `consumer-saved-places-list` returns the guest's likes, newest first, capped at the newest 100 (`truncated` is true when there are more). It feeds Me › Liked (`apps/mobile/consumer/src/app/(tabs)/me/saved.tsx`) and the heart's state everywhere.
- **Quiet likes:** a like backfilled from before Social existed is stored with `quiet` true. It fills the member's own Liked list but never appears in the feed, on a place, in a count or in the likes preview. A real tap on a quiet like makes it loud, with the time of the tap.

## Viewed

- **What makes it:** opening a place's profile. Each open adds a new row to the view log, so opening the same place twice is two events in the feed, and the older one stays.
- **Signed out:** a visitor's open is still a view, but with no person. It is written with no member, optionally tagged with the device's own session id (`anonymous_id`), and a reopen by the same session within 30 minutes is the same view. Signed-out views are capped per address and place an hour (the `anonymous_views_per_address_place_hour` limit, set in Admin › Limits); past the cap nothing is written and the answer looks the same. These views count for the place's owner in Mesita Business but never appear in the feed or on a person card. A signed-out view may carry a `source`, `google` or nothing: the guest web sends it when the address has `utm_source=google`, and it is written on the row's insert only ([Google](../business-app/google.md)).
- **Views also drive the Enricher.** Each signed-in member's view counts once per place toward the threshold that starts an automatic Enrich, and later toward the periodic Update and Update Reviews runs. A failure there never fails the view. How those thresholds work is in [Enrichment](../enrichment/README.md) and [Updation](../updation/README.md).

## Views: the card was on the screen

How many times a place is seen, opened or not (MESITA-7470). It is a count, not an event: no member, no visitor id, never in the feed.

- **What counts:** at least half of the place's card on the screen for one second. A card that only loaded, or that a scroll flew past, does not.
- **Once per half hour:** the same place on the same phone or browser again within 30 minutes is the same view, whatever the screen.
- **Where:** Home's cards (phone), Search's card and list, Memo's places, and the places named in the Social feed (phone). Typed search suggestions, the guest's own Liked list and Pay's place lists do not count: the guest went there for that place already.
- **How it travels:** the app gathers ids and sends one batch every ten seconds, and when it goes to the background (`apps/mobile/shared/src/lib/seen-places.ts`, `apps/web-landing/src/lib/seen-places.ts`). `consumer-impressions-record` adds them to `place_impressions`.
- **What it drives:** only Mesita Business's Views number. It never starts an Enrich or an Update, and Discovery does not read it.
- **Counted since 19 December 2026**, so Views starts at zero while Opens has its whole history. No views-to-opens percentage is shown for that reason. The phone counts from the first app build that carries this.

## Refusals and edge cases

- **No visited event.** `consumer-activity-track` refuses `went`, and every reader drops it. The table's CHECK still allows the value, so it could return without a migration.
- **Only Mesita places.** A Google-only card (an id starting `g:`) is refused with 400 until it becomes a Mesita place. A place that does not exist answers 404 "That place isn't available".
- **No location is stored.** Older apps may send `lat` and `lng` with an event; they are ignored. The distance a feed row shows is the guest's distance to the place, measured at read time.
- **The test guest:** their views are not recorded and their likes are always quiet, so only their own Liked list sees them.
- **Recording never checks privacy.** A Private member's events are stored like anyone's; the readers decide who is shown and how ([Privacy levels](privacy-levels.md)).
- **Recording never checks the owner.** A like, a view and a share are written for every Mesita place, whether or not anyone has claimed it: no writer reads `place_members` or the claim. Business Opens and Customers read every row with no date floor, so an owner who claims a place sees its views, likes and customers from before the claim on day one. A gate on the claim here would leave a new owner's Analytics empty.

## Counts a place shows

The Stats card on a place's Overview tab shows **Mesita Views** (every time the place's card was on a screen, the same Views as Mesita Business) and **Mesita Likes** (`place_like_counts`: likes of Public members, not quiet), read by `_shared/social/place-activity-stats.ts`. Opens are never a number customers see (Pato, 2026-12-28, MESITA-8117); the feed is where an open shows, as an event beside likes. Views are counted since December 2026, so a place with fewer views than likes, or whose views could not be read, shows only its likes. Mesita Likes is the same total as the likes preview on place cards and Admin's place search ([Where the data lives](where-the-data-lives.md)): counting a Private member's like would tell the minute it was made (MESITA-8173).

## Code

- Write: `consumer-activity-track/index.ts`, `_shared/social/activity-record.ts`.
- Kinds and place-id check: `_shared/social/place-activity.ts` (`ACTIVITY_KINDS`, `isMesitaPlaceId`).
- Tables: `place_activity` (likes and each member's latest view) and `place_events` (every view) — see [Where the data lives](where-the-data-lives.md).

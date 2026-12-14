# The feed

The feed is Home's **Social** chip: every shown member's likes and views, one event per row, with no grouping and no "and N others". Since MESITA-6938 it is ranked like Places (Pato, 2026-12-14: "half distance de 10 y distance exponent de 3 sin límite de radio"). It reads one Edge Function, `consumer-activity-list`, and shows nothing the server did not send: no sample or mock rows. On the phone it is `apps/mobile/src/features/social/screens/feed-screen.tsx`, drawn under Home's own header; a link with `?lens=social` opens it.

## Which events

- **One person, one place, one verb per row.** Nothing collapses and there are no day headings. The guest's own events appear like anyone's, in the third person.
- **The pool:** the newest events the guest may see, up to the **Latest events** cap, a number set in Admin › Discovery's Social card (`discovery_config.social.latestEvents`; [Discovery](../discovery/README.md)). Then the feed ends. A place's own Social tab has no cap, no ranking and no circle; it stays newest first ([On the place profile](on-the-place-profile.md)).
- **At a point** (Current location, a saved address) there is no radius. The pool is ordered by **Score = Recency × Proximity**: Recency = (1/2)^(age hours ÷ recency half-life), Proximity the lanes' own curve 1 ÷ (1 + (distance ÷ half distance)^exponent). They start at a 24 h half-life, 10 km and 3 (`social.feedHalfLifeHours`, `feedHalfKm`, `feedDistanceExp`, Admin › Discovery › Social › Feed ranking). A far event only sinks; it is never cut. Equal scores keep the newest first. A place with no coordinates scores 0.
- **In a picked city** the phone sends the city's centre and its circle's `radiusKm`, the same circle Home's Places reads. Only events at places inside it count, newest first, and the rows carry no distance.
- **With no point**, newest first.
- The fixed 15 km circle (`NO_SCREEN_RADIUS_KM`) no longer applies to the feed.
- **Who appears** is the server's call ([Privacy levels](privacy-levels.md)): Private members never; members the guest blocked, or who blocked the guest, never ([Block and report](block-and-report.md)); places a guest may not see are dropped.
- **A Private viewer sees nothing.** A guest who is Private, a minor, or has no year of birth gets no rows and a notice instead: "Your profile is private", "Social is for guests over 18", or "Add your year of birth", with a button to Me › Profile where a fix exists.

## A row

Three parts: the face on the left, the sentence in the middle, the place's photo on the right, with a hairline under each row.

- **The face** is the member's photo (only a Public adult with Instagram has one here), else a circle in the sex's colour with the age in it, else a plain grey circle. No badge on the face: no Instagram mark, no verb icon, no Plan.
- **The sentence** is one catalog line, `home.social.row.saved` or `home.social.row.viewed` — "Ana liked Cosmo", "Ana viewed Cosmo" — in the guest's language and word order, led by the first name. The name and the place are underlined because they are the two things the row opens.
- **The muted line** under it: the member's @handle when the server sends one, then a clock and how long ago, then the distance, "· 1.2 km".
- **The distance is the guest's distance to the place**, measured by the server and sent as `distanceKm`. Where the event happened is never stored or sent. With no point for the guest or the place, the row shows no distance.
- **The place's photo** is a small rounded square; a Google-only place, or one with no photo, shows the first letter of its name.
- **Two targets:** the face and the sentence open [the person card](person-card.md) (every row, the guest's own included); the photo opens the place.

## Paging

The server returns 20 rows at a time. Each call reads the pool (50 rows a walk, at most 20 walks) and returns one slice of its order (`rankedFeed` in `_shared/social/activity-feed.ts`). The cursor is sealed (encrypted) by the server and holds the pool's time and how many events were delivered: an event written after the first page waits for the next refresh, so the order never shifts while the guest scrolls, and the Latest events cap is counted on the server's own number. A place's Social tab still walks back row by row with a cursor naming the last row delivered. A **More** button under the last row loads the next page.

## New posts

New likes are counted live and loaded only when the guest asks. A thin grey strip sits above the first row:

- "Checking for new events" with a spinner while a read runs, "Up to date" otherwise.
- **"N new posts"** while the Realtime channel `feed:all` has announced likes that are not loaded yet. Loading them reads the list again from its first page, because a new like is ranked and may not land on top. The database announces a like the feed would show (not quiet, by a member who is not Private or deleted) as `{ kind: "feed", id: <place id> }`. With a circle, an announcement counts only for a place already in the list (`countsAsNew`, `features/social/new-posts.ts`); without a point, every one counts. The count is a hint; the next read applies the real rules. Views are never announced. The topic is described in [Realtime topics](../realtime/topics.md).
- **The list never moves by itself.** Tapping the strip, scrolling back to the top or pulling down reads again from the newest page (dropping the pages below it first) and clears the count.
- The channel is held only while the feed is on screen. When it is not joined, the feed re-reads every 30 seconds while it is on screen (`LIVE_MS`).
- Loading shows a skeleton. A failed re-read keeps the list on screen; the error state shows only when there is no list.
- **Empty:** "No activity yet" over "When members like or view a place, it shows up here."

## Signed out

The feed is open to visitors. Every person is "Guest" with the age-and-sex face, never a name, photo or handle, and every time is rounded to the start of its day (UTC). Tapping a row's person asks the visitor to sign in first, because the person card is for members. The guest web shows the same signed-out feed ([Social on the guest web](guest-web.md)).

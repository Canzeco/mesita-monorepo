# The feed

The feed is Home's **Social** chip: every shown member's likes and views at places near the guest, one event per row, newest first. It is a plain chronological list with no ranking, no grouping and no "and N others". It reads one Edge Function, `consumer-activity-list`, and shows nothing the server did not send: no sample or mock rows. On the phone it is `apps/mobile/src/features/social/screens/feed-screen.tsx`, drawn under Home's own header; a link with `?lens=social` opens it.

## Which events

- **One person, one place, one verb per row.** Nothing collapses and there are no day headings. The guest's own events appear like anyone's, in the third person.
- **Near the guest:** only places within a fixed 15 km circle (`NO_SCREEN_RADIUS_KM`) of the guest's point, which is Home's location. With no point there is no circle and every place counts.
- **Not endless:** the feed stops after the **Latest events** cap, a number set in Admin › Discovery's Social box (`discovery_config.social.latestEvents`; [Discovery](../discovery/README.md)). A place's own Social tab has no cap and no circle ([On the place profile](on-the-place-profile.md)).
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

The server returns one page at a time. It walks back through the events 50 rows at a time, at most six walks per call, until it holds 20 inside the circle. When the circle is sparse a page can come back short, or even empty, with a `next` cursor. The cursor is sealed (encrypted) by the server: it names the last row delivered, never an offset or a time, so new events can arrive on top while the guest scrolls, and the Latest events cap is counted on the server's own number. A **More** button under the last row loads the next page.

## New posts

New likes are counted live and loaded only when the guest asks. A thin grey strip sits above the first row:

- "Checking for new events" with a spinner while a read runs, "Up to date" otherwise.
- **"N new posts"** while the Realtime channel `feed:all` has announced likes that are not loaded yet. The database announces a like the feed would show (not quiet, by a member who is not Private or deleted) as `{ kind: "feed", id: <place id> }`. With a circle, an announcement counts only for a place already in the list (`countsAsNew`, `features/social/new-posts.ts`); without a point, every one counts. The count is a hint; the next read applies the real rules. Views are never announced. The topic is described in [Realtime topics](../realtime/topics.md).
- **The list never moves by itself.** Tapping the strip, scrolling back to the top or pulling down reads again from the newest page (dropping the pages below it first) and clears the count.
- The channel is held only while the feed is on screen. When it is not joined, the feed re-reads every 30 seconds while it is on screen (`LIVE_MS`).
- Loading shows a skeleton. A failed re-read keeps the list on screen; the error state shows only when there is no list.
- **Empty:** "No activity yet" over "When members like or view a place, it shows up here."

## Signed out

The feed is open to visitors. Every person is "Guest" with the age-and-sex face, never a name, photo or handle, and every time is rounded to the start of its day (UTC). Tapping a row's person asks the visitor to sign in first, because the person card is for members. The guest web shows the same signed-out feed ([Social on the guest web](guest-web.md)).

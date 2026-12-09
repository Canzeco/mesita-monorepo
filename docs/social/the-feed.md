# The feed

Home's **Social** chip draws the feed under Home's own header (`features/social/screens/feed-screen.tsx`, MESITA-4758); a link with `?lens=social` opens it. It reads `consumer-activity-list` and nothing else: no mock or sample rows (MESITA-2591).

## One plain list

**One person, one place, one event per row** (MESITA-2532): nothing collapses, no row says "and N others", and there are no day headings (MESITA-2528). The list is **newest first**, by time alone, and always third person: the guest's own row names them like anyone else (MESITA-3051).

**Which places:** only places inside a fixed 15 km circle (`NO_SCREEN_RADIUS_KM`) around the guest's point; with no point there is no circle. The all-places feed stops after the **Latest events** cap (`discovery_config.social.latestEvents`, Admin › Discovery's Social box; [Admin Discovery](../discovery/admin-discovery.md)); a place's own Social tab is not capped.

**Who appears** is the server's call (`consumer_social_level`; [Privacy levels](privacy-levels.md)). A Private viewer, a minor or a guest with no birth year gets no rows and a notice instead (`blocked`: `private`, `minor`, `no_birth_year`), with Change privacy or Open Profile where a fix exists, which opens Me › Profile.

## A row

**Three things** (MESITA-2591): the face on the left, the sentence in the centre, the place's photo on the right, a hairline under each row.

- **The face** is the member's photo; without one, a circle in the sex's colour with the age in it ([Privacy levels](privacy-levels.md)); else a plain grey circle. **There is no mark on the face**: no Instagram bubble, no verb badge, no Plan (the Instagram mark lives on the person card).
- **The sentence** is one catalog line, `home.social.row.saved` or `home.social.row.viewed` ("Ana liked Cosmo", "Ana viewed Cosmo", in the guest's language and word order), **led by the first name** (MESITA-3070). The name and the place are underlined (MESITA-2608): they are the two things the row opens.
- **The muted line** under it: the member's **@handle** when the server sends one (a Public adult with a shown Instagram, [Instagram is back, for Social](instagram-for-social.md)), then a clock and the time ago, then the distance, "· 1.2 km". A masked handle is never drawn.
- **The distance is from the guest to the place** (MESITA-6190): the server measures the guest's point to the place and sends only `distanceKm`. Nothing about where the event happened is stored or leaves the server (MESITA-2946; MESITA-6207 dropped the stored point). No point for the guest, or none for the place, and the row shows no distance.
- **The place's photo** is a small rounded square; a Google-only place, or one with no photo, shows the name's initial.
- **Two targets, never both** (MESITA-2542): the face and the sentence open [the person card](person-card.md); the photo opens the place. Every row opens the person card, the guest's own included (MESITA-2609).
- Each row's list key carries its position (MESITA-6337): signed out every time is rounded to the day and every name is "Guest", so two rows could otherwise share a key.

## Paging

**A page at a time** (MESITA-3220, MESITA-5994): the server walks back 50 events at a time, at most six walks, until it holds 20 inside the circle. A page can come back short, or empty, with a `next` when the circle is sparse. The cursor is sealed by the server (MESITA-6190): it names a place in the feed, never an offset or a time, so new events can land on top while the guest scrolls. The app sends `shown`, how many rows it holds, and the cap counts the events the cursor says were delivered. A **More** button under the last row asks for the next page.

## New posts

**Counted live, loaded when the guest asks** (MESITA-5814, MESITA-5936). A thin grey strip sits above the first row: "Checking for new events" with a spinner while a read runs, "Up to date" otherwise, and **"N new posts"** while the feed's Realtime channel (`feed:all`, [Realtime topics](../apps/realtime-topics.md)) has announced likes not loaded yet. Views are never announced; they show at the next read.

- `feed:all` carries every place's likes as `{ kind: "feed", id: <place id> }`. With a circle, a like counts only at a place the list already shows (`countsAsNew`); without a point, every like counts. The count is a hint: the read applies the real rules.
- **The list never moves by itself.** Tapping the strip, scrolling back to the top or pulling down reads again from the newest page (the pages below it are dropped first) and clears the count.
- The channel is held only while the feed is on screen; a return rejoins and reads once. While it is not joined, the feed re-reads every 30 seconds while on screen (`LIVE_MS`).
- A failed re-read keeps the list on screen; the error state shows only when there is no list. Loading is a skeleton.

**Empty:** "No activity yet" over "When members like or view a place, it shows up here."

## Signed out

The feed is open to a visitor (MESITA-4246): every person is "Guest" with age and sex, no photo or handle, and every time is rounded to the day. A row's person card asks the visitor to sign in first.

## A place's own Social tab

The place screen's **Social** tab (`features/place/screens/social.tsx`, MESITA-3417, MESITA-6363) lists who viewed and liked that place, newest first, with no circle and no cap. While the tab is on screen, each like of this place on `feed:all` raises "N new posts" as its first row; a tap reads the list again. That tab never polls.

**History.** The web guest app's feed (deleted, MESITA-6289) had Instagram and VIP bubbles on the face, a floating person card and infinite scroll; none of it is in the phone app.

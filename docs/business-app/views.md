# Views

**Views** (Engagement until 2026-12-23; Pato, MESITA-7750) is the sub-page of [Activity](monitor.md) that shows how often guests see a place, open it and like it: Views, Opens and Likes on one page (MESITA-7474), at `/places/<id>/activity/views`.

**The Activity pattern** (Pato, 2026-12-21, MESITA-7650: "keep design consistency across all the activity pages"; `views/ViewsAnalytics.tsx`): Export, the row of numbers, the graphics, one table. The numbers are **Views · Opens · Likes**, the tiles every Activity page wears, each with its one-line meaning. Under them one card holds three charts, a bar a day for the period (7, 30 or 90 days; 30 for all time), three across from 1280px and stacked below it, each in its own colour: grey for Views, ink for Opens, pink for Likes (Pato: "try using different color", "separate views and opens and likes"). Under each chart sit its own rows. Views: where the card was seen, **Home · Search · Social**, and Memo only where it has a count, since its chat is closed (MESITA-8100). Opens: **Guests · Came back · Anonymous**. Likes: **Like rate**, the opens that became a like. Nothing picks a chart; all three always show. The table is last: Opens as the page opens, Likes at `?list=likes`, picked by the two words in the table's head, and Export follows the open one. Views has no table, since a view never says who. If the numbers fail to load, one quiet line says so, the tiles read "—" and the charts are left out. One guest's opens show the table alone. The phone draws the same page without the bars: the numbers, each one's rows under its coloured dot, the table. **Views** is the place's card on a guest's screen; **Opens** is the profile opened ([how each is counted](../social/the-two-events.md#views-the-card-was-on-the-screen)). The clicks table is the log of every open, a reload included, from `place_events` (written by triggers, never overwritten). A signed-out open is an **Anonymous user** row, "Anonymous user · 4F2A91", from the guest web's per-browser `anonymous_id`, with no face, handle or customer key; a reopen by the same id within 30 minutes is one click. A Public member is named: the first name and photo, and the Instagram handle, in full, only where Social would show it (`place_shown_handle`).

## A private member

Pato, 2026-12-30 (MESITA-8185): a team never learns who opened or liked its place when that member is not Public (Private, under 19 by the year, no year of birth, the test guest; [Privacy levels](../social/privacy-levels.md)).

- **What the row says:** "A private user" ("Un usuario privado") and the day (UTC). No name, photo, handle, customer number or hour, and the row itself carries nothing that ties it to another. The page's cursor carries only that day and how many of its private rows were read.
- **As the profile is now.** Public again, every row shows its member; turned Private, the name leaves every past row at once.
- **From the next UTC day,** after that day's other rows, as in Social: a row that appeared at once would tell its minute. An empty list under a number above 0 says that private rows show from the next day, so some may not be listed.
- **Older events too,** unlike Social: the team already had these rows, with names.
- **Opens and Likes are never one list.** A private open beside a private like would be one person's. A call that names no list reads opens.
- **One guest's opens** (`?customer=`) hold no private row, and Customers lists nobody for a private like ([Activity](monitor.md)).
- **Export** writes the same rows. **The numbers and charts** count everyone, at once, and name nobody. At a place with very few opens they can still say more than the rows: **Guests** 1 and **Came back** 1 over two private rows mean one person opened it on two days. Kept: the counts do not change (MESITA-8185).
- **Where money or a table is involved** (bills, vouchers, gifts, reservations, payouts, the scan of a full [rewards card](../rewards/README.md)) the place keeps the name it needs.
- **Mesita's staff** acting as a place read the same rows; Admin's own tickets still name the member.

`place_views_page` (SQL) is the one read: opens or likes, 31 rows, two walks of `place_events (place_id, kind, created_at desc, id)` that stop at the page size. `place_views_log`, the read before it, answers without private rows until a later migration drops it.

The numbers, the chart's days and the tables all follow the page's period, read by `business-place-views-get` and `business-place-views-log-list`.

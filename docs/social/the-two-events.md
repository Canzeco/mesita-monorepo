# The two events

Edge Functions alone read and write both tables. `place_activity` keeps one row per member, place and kind; `place_events` gets a new row for every open and never overwrites one (trigger `place_activity_to_events`, `20261107210000_every_open_is_a_view.sql`), and the feed (`place_activity_feed`) and the person card (`place_activity_history_by`) read views from it:

- **saved** (shown as "liked"): the heart (the Like tile). It lives on the server.
- **viewed** (shown as "viewed"): the member opened the place profile. Opening it again moves the `place_activity` row's time forward and adds a new `place_events` row, so a reopen is a new event in the feed; the old one stays.
- **No visited.** There is no third event for now (MESITA-2567, Pato: "for the moment there is no visited. there is only viewed and liked. thats it."). The place profile has no "I went" button, `consumer-activity-track` refuses `went`, and readers drop it. The table's CHECK still allows `went`, so it can come back without a migration; there were no `went` rows when it went.

Only Mesita places count: `consumer-activity-track` refuses a Google-only card (`g:` id) until it becomes a Mesita place.

**Liked is the server's list.** The phone app reads the guest's likes with `consumer-saved-places-list` (Me › Liked and every heart). A tap shows at once, is put back if the write fails, then the list is read again. Signed out, a Like asks the visitor to sign in first and finishes after.

`quiet` rows (MESITA-2460) are pre-Social saves uploaded once by the deleted web app's first sync: they fill the member's own Liked list but never appear in the feed, on a place or in the likes counts.

# The two events

One row per member, place and kind in `place_activity`, which only Edge Functions can read or write:

- **saved** (shown as "liked"): the heart. Saved lives on the server now, and the browser's copy is a cache.
- **viewed** (shown as "viewed"): the member opened the place profile. Opening it again moves the row's time forward.
- **No visited.** There is no third event for now (MESITA-2567, Pato: "for the moment there is no visited. there is only viewed and liked. thats it."). The place profile has no "I went" button, `consumer-activity-track` refuses `went`, and readers drop it. The table's CHECK still allows `went`, so it can come back without a migration; there were no `went` rows when it went.

Only Mesita places count. A Google-only card (`g:` id) is saved in this browser only until it becomes a Mesita place.

**Saved sync.** Each time the app shell mounts, it loads the guest's saved places from the server and takes the server's list as the truth. The first sync in a browser also uploads, once, any saves made before the server held them — **quietly** (MESITA-2460): those were saved when saves were "only in this browser", so they fill the member's own Saved list but never appear in the feed or on a place's line. A real tap on the heart is a normal, visible save. If the server can't be reached, the browser keeps its cached list. Signing in as a different member clears that cache.

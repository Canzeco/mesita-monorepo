# C1.4 Home › Social on the web

The place screen's Social tab (Home's third lens, `/home/social`, was deleted in MESITA-6709; the address is a 308 to `/`), in `apps/web-landing`, behind `GUEST_WEB` like every guest page.


- **The read.** `src/lib/api/activity.ts` has one call, `consumer-activity-list` (open in the anonymous gate), with Home's point as `lat`/`lng`, or a `place_id` for one place. A visitor is paged by `shown`, how many events the list already holds; `next` only says another page follows. The function is `verify_jwt = true` and the publishable key passes its gateway.
- **What a visitor sees** is what the server sends anyone without an account: every person is "Guest", their age on their sex's colour (the phone's pink, blue and black; a grey disc without an age), the place's distance, and the time cut to its day, shown with the phone's clock ("14h", "3d"). The web draws no photo and no handle of a person even if one arrives. The words are "views" and "likes", never "visits".
- **Taps.** A row's face and name open `/app`: a person's card is the phone's, and the web has no person page. The place's name and photo open `/place/<slug>`. A Google-only place shows its initial, never a photo.
- **No Your place · Referrals pair**: that pair is for Nearby and Popular only ([C1.1](home.md)), as on the phone (MESITA-6643).
- **No Realtime and no timer.** The feed never asks by itself: the grey strip ("Up to date") reads the newest page again when tapped, and the list's foot asks for the next page. The CSP needs no `wss:`, and an idle tab makes no calls.
- **The place's Social tab** (`SocialPlaceList`, which `PlaceView` passes to the package's `renderSocial`) lists the same reduced rows for one place in a white card, "Guest liked this place", with Show more. With nobody yet it shows the package's "No activity here".
- **Files.** `src/components/guest/home/Social*.tsx` (the feed, the row sentence, the face, the place list). The words are `home.social.*`, `social.*` and `place.social.*` in the three catalogs, the phone's where it has them.

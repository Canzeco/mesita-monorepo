# Social on the guest web

The guest web at mesita.ai (`apps/web-landing`) shows Social read-only, exactly as the server shows it to anyone without an account. A visitor can read the feed, a place's Social tab and the likes preview on Home cards, but cannot like, open a person card, block or report: those live in the phone app, and every such button sends the visitor to the download page, `/app`. The rest of the guest web is in [Guest web](../guest-web/README.md).

## What a visitor sees

- **Home › Social** at `/home/social` (`components/guest/home/SocialHome.tsx`, `SocialFeed.tsx`), behind the `GUEST_WEB` switch like every guest page. It reads `consumer-activity-list` from Home's point (the active location, else the browser's fix, else none). The server answers as it answers any signed-out caller: every person is "Guest" with the age-and-sex face, never a photo or a handle, and every time is cut to the start of its day. The web never draws a photo or handle even if one arrives.
- **A row** has two doors: the face and the name open `/app` (the person card is the phone's), and the place's name and photo open the place.
- **No live updates.** No Realtime channel and no timer: the "Up to date" strip reads the newest page again only when tapped, so an idle tab makes no calls. The next page loads as the foot of the list scrolls into view.
- **A place's Social tab** (`SocialPlaceList.tsx`, inside `PlaceView.tsx`) lists that place's rows in one white card: face, who did what, and when; no place photo. It is read when the tab opens, with **Show more** for the next page.
- **The likes preview** on Home cards (`HomeLikesBar.tsx`) follows the same rule and sentence as the phone ([The likes preview on Home](likes-preview-on-home.md)), unfiltered by blocks because the visitor has no session.

## What the web writes

Opening a Mesita place on the web records a signed-out **view** (`components/guest/place/track.ts`): `consumer-activity-track` with `kind: "viewed"`, the place id and the browser's own visitor id as `anonymous_id`. It is fire-and-forget; a failure is never the visitor's problem. Such views count for the place's owner and are capped per address and place, and they never appear in the feed ([The two events](the-two-events.md)).

The **Like** tile on the web's place screen does not write anything: it opens `/app` (`components/guest/place/place-actions.tsx`).

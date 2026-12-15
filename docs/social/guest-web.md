# Social on the guest web

The guest web at mesita.ai (`apps/web-landing`) shows Social read-only, exactly as the server shows it to anyone without an account. A visitor reads a place's Social tab; Discover has no Social feed. A visitor cannot like, open a person card, block or report: those live in the phone app, and every such button sends the visitor to the download page, `/app`. The rest of the guest web is in [Guest web](../guest-web/README.md).

## What a visitor sees

- **No Home › Social.** The web has no Social feed of its own (the old Home feed's code is gone, MESITA-6995); Social shows only inside a place. Every person is "Guest" with the age-and-sex face, never a photo or a handle, and every time is cut to the start of its day, as the server answers any signed-out caller (`consumer-activity-list`). The web never draws a photo or handle even if one arrives.
- **No live updates.** No Realtime channel and no timer: a place's rows are read when its tab opens, so an idle tab makes no calls.
- **A place's Social tab** (`SocialPlaceList.tsx`, inside `PlaceView.tsx`) lists that place's rows in one white card: face, who did what, and when; no place photo. It is read when the tab opens, with **Show more** for the next page.
- **The likes preview** on Home cards (`HomeLikesBar.tsx`) follows the same rule and sentence as the phone ([The likes preview on Home](likes-preview-on-home.md)), unfiltered by blocks because the visitor has no session.

## What the web writes

Opening a Mesita place on the web records a signed-out **view** (`components/guest/place/track.ts`): `consumer-activity-track` with `kind: "viewed"`, the place id and the browser's own visitor id as `anonymous_id`. It is fire-and-forget; a failure is never the visitor's problem. Such views count for the place's owner and are capped per address and place, and they never appear in the feed ([The two events](the-two-events.md)).

The **Like** tile on the web's place screen does not write anything: it opens `/app` (`components/guest/place/place-actions.tsx`).

# What exists today

Nothing guest-facing exists for events. There is no events table, no Edge Function, no guest type, no settings, no admin page, no action on the place screen and no Events pill on Home. A search of the apps, `packages/place-profile` and `supabase/` for events, RSVPs or an `event_id` on a reservation finds none. Do not add an Events tile on Me or a second place-screen action beside Reserve to make the feature look real.

## Things that sound related but are not

- **Home's Social chip** is live, but it is the members' feed of likes and views, not happenings at a place ([Social](../social/README.md)).
- **Discovery's "Mesita Social Search"** source is declared in `_shared/discovery/discovery-surface.ts` (key `mesita_social`) as "Events that places host", marked `live: false`: no engine retrieves events. Admin Discovery's Social box sets the members' feed's length and its distance and recency ranking, not events.
- **Discovery's signals score the place**, not what it is doing tonight. If events are ever read, they arrive through that Mesita Social Search source, not as a new signal ([Discovery](../discovery/README.md)).

## The word "event" is already used in engineering

These uses stay, and none of them is a guest happening. Guest copy never calls any of them an event.

- **`place_events`** — the log of every click (a profile open, kind `viewed`), like and share of a place, read by Social and by Mesita Business's Engagement ([Where the data lives](../social/where-the-data-lives.md)).
- **`place_enrichment_events`** — the Enricher's step log, one row per step across every place; in the place document model it is the top-level `events` feed ([Places](../places/README.md)).
- **`consumer_analytics_events`** — screen instrumentation written by `consumer-event-track`.
- **`funnel_events`** — one raw row per step of a funnel (adding a place), written by the Edge Function that runs the step.
- **`place_open_events`** — one row per open of a Google-only result; **`admin_operator_events`** — one row per finished admin action.
- **Stripe events** — webhook deliveries handled by `webhook-stripe-event`, `webhook-stripe-platform-event` and `webhook-stripe-payout-event` (`stripe_connect_events`, `stripe_platform_events`).
- **Store events** — Apple's and Google's notifications about in-app purchases, handled by `webhook-apple-store-event` and `webhook-google-play-event` behind the `store_purchases` flag, which is off; each store transaction is one row of `store_transactions` ([Store rules](../mobile-app/store-rules.md#store-billing-built-dark)).

## Nightlife is already places

The catalog sees nightlife as kinds of place, not as happenings. `night_club`, `dance_hall`, `live_music_venue`, `comedy_club` and `karaoke` (also Bar) are Google categories mapped to the Club family (slug `night_out`) in `_shared/places/catalog-families-dictionary.ts`. `event_venue` maps to the leftover `undefined` family, so no guest rail shows it. Those describe what a place is; an event is something that place is doing tonight ([Families](../families/README.md)).

## Scope

Events only. Experiences and communities as entities of their own are out: each would be a second entity beside the place, which Mesita does not allow. A cooking class held at a place is an event of that place.

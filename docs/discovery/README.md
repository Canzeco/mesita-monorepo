# Discovery

**Discovery is how a guest finds a place on Mesita.** It answers four kinds of question, each with its own pipeline: "find this place by name" (**Name**, the Search bar), "what is on the map I am looking at" (**Map**, the Search tab), "what should I try" (**Catalog**, Home's list) and "somewhere quiet for a first date" (**Deep**, used by the Chat Agent). A pipeline pulls candidates from **sources** (Google Autocomplete, Google Text Search, Mesita's own places, and an unbuilt events source), drops the ineligible ones with **gates** (Family and Radius), and orders the rest with **signals** (Description, Proximity, Google). One **factor**, Premier, the paid plan, multiplies the score in the ad slots and never excludes. Only Mesita's own places are ever ranked; Google is reached only when someone types a name.

Home and the Map rank with **lanes**: a lane is one recipe row of exponents in one formula, **Score = Premier × Google × Foursquare × Payments × Timing × Proximity**. Every feed a guest sees is two lanes woven together: an **Organic** lane that ignores the plan, and an **Inorganic** lane whose places fill the ad slots, where Pro and Max places win. Home re-shuffles each reload so a guest sees new places; the Map shows the best places inside the ring on screen. The operator tunes every lane, the weave and the search bars on one admin page, Admin › Discovery, which writes the `app_config.discovery_config` blob.

The model is code, not prose: `supabase/supabase/functions/_shared/discovery/discovery-surface.ts` declares every source, signal, gate and pipeline, its admin twin (`apps/web-admin/src/app/(app)/filters-config/discovery-surface.ts`) is pinned equal by `discovery-surface.contract.test.ts`, and `discovery-surface.test.ts` checks it against the call sites. The Name pipeline is [Search](../search/README.md), the Map is [Map](../map/README.md), Deep and the Chat Agent are [Chat agent](../chat-agent/README.md), and what an owner buys to get the Premier factor is [Premier](../premier/README.md).

## Topics

- [The model](the-model.md)
- [Signals and the Premier factor](signals.md)
- [The score](the-score.md)
- [Lanes and feeds](lanes-and-feeds.md)
- [One Home list](one-home-list.md)
- [The Home feed](home-feed.md)
- [Admin Discovery](admin-discovery.md)
- [Known limits](known-limits.md)
- [Retired](retired.md)

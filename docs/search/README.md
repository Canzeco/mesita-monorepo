# Search

**Search is how someone finds a place by typing its name.** It is Discovery's **Name pipeline**, and it rests on one decision: **Google's name is canonical**. Mesita never searches its own places by name. Every typed query goes to Google (Autocomplete, and for the guest bar Text Search too); each Google hit that Mesita already holds, matched by Google Place ID, comes back as the Mesita place with its card; a hit Mesita does not hold comes back as a Google-only row that the guest can add. A place neither Google API returns is not found.

The same pipeline serves four callers with different caps and rules: the guest's Search bar on the phone (`consumer-places-suggest`), the Add a place pickers, the Business search (Business › Places via `business-place-find`), and the Chat Agent. Only the guest bar returns **Locations** (cities, regions, schools) as well as places. Every bar keeps Google's order, and none has a minimum of stars or reviews. Signed-out visitors never reach Google: on mesita.ai the bar filters the places already on the map by name.

Code, in `supabase/supabase/functions/_shared/discovery/`: `name-pipeline.ts` (the callers' entries, the request flow, the wire), `name-lane.ts` (the lane row, the merge, the order), `name-request.ts` (the mode, input and session token checks), `name-search.ts` (the fast and deep searches), `name-chat-lookup.ts` (the Chat Agent's lookup), `name-pipeline-google.ts` (the Google calls and the type gate) and `name-stamp.ts` (the stamp against Mesita's catalog, the Details budget, the Mesita cards). The caps live in `discovery_config.name` and `name.admin`, with no control in the console since MESITA-7448; [Admin Discovery](../discovery/admin-discovery.md) › Search bars edits only the guest bar's wait. Where Search sits among the other pipelines is [Discovery › The model](../discovery/the-model.md).

## Topics

- [The Name pipeline](name-pipeline.md)
- [Callers and caps](callers.md)
- [Errors and limits](errors-and-limits.md)

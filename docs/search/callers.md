# Callers and caps

Four kinds of caller run the Name pipeline, each through its own Edge Function with its own caps and rules. The guest's Search bar is the richest (deep mode, Locations, the Minimum Google order); the business search is places only in Google's order; the Chat Agent makes one Text Search per lookup. Signed-out visitors on the phone never reach Google; mesita.ai's Discover bar does, under the per-caller limit. All caps live in `discovery_config.name` and `name.admin` and are edited on [Admin Discovery](../discovery/admin-discovery.md) › Search bars, where the two slices are labelled **Guest Search bar** and **Business search** (until MESITA-7416 the admin console's finder used it too).

| Caller | Edge Function | Mode | Caps | Locations | Order |
|---|---|---|---|---|---|
| Guest Search bar (phone) | `consumer-places-suggest` | deep | `name.deep` (Autocomplete rows, Text Search rows) | yes | Minimum Google |
| Add a place pickers (phone, mesita.ai) | `consumer-places-suggest` | fast | `name.fast` | dropped by the client | Google's |
| none since MESITA-7416 | `admin-places-suggest` | fast | `name.admin` Autocomplete rows | no | Google's |
| Business › Places, Claim your place | `business-place-find` | deep | `name.admin` (Autocomplete rows, Text Search rows) | no | Google's |
| Chat Agent | in `consumer-memo-ask` | one Text Search | Chat's place limit | no | Google's |

## The guest Search bar

- The phone's Search tab sends what the guest typed once they have stopped typing for `name.idleSec` seconds (`suggestPlaces` in `apps/mobile/shared/src/features/discovery/api.ts`), in deep mode, biased to the map's point. A new session token starts after every pick or clear.
- It is the only caller that gets Locations and the Minimum Google order ([The Name pipeline](name-pipeline.md)).
- A caller that still sends `mesita` as the mode is served deep; no mode at all is fast.
- **Signed-out visitors** on the phone never reach Google: the anonymous gate (`packages/place-profile/src/lib/anonymous-gate.ts`, shared by the phone and the web) answers `consumer-places-suggest` with an empty list without calling it. On mesita.ai, Discover's bar (MESITA-7298) and Add a place send it past the gate (`invokeAddEF`), with the publishable key and no session: fast after 250 ms, deep after a second's rest, biased to the map's point, places and Locations both; each call takes a slot of `google_suggests_per_caller_hour`. The places the map already loaded match by name at once beside it (`name-filter.ts`). See [Discover's search bar](../guest-web/search-bar.md).

## The Add a place pickers

The phone's and mesita.ai's Add a place flows search Google in fast mode (Autocomplete only, capped by `name.fast`) and drop Location rows. A row Mesita already holds comes back with its Mesita id, so the flow can open it instead of adding it. The flow itself is [Creation](../creation/README.md).

## Admin › Places and Multiple Places

Places (`/manage-single`) filters Mesita's own list in the browser and asks Google nothing. Multiple Places' Google Search is `/api/bulk-search` → `admin-places-discover` (super-admins only) → `internal-places-discover`: Text Search with Mesita's place types and the stored Google floors. No console page calls `admin-places-suggest` since MESITA-7416; it still answers.

## Business › Places

`business-place-find` (`_shared/business/claim-search.ts`) is the owner's search for claiming or adding a place ([Business app](../business-app/README.md)).

- `q`: the pipeline in deep mode with `name.admin`'s two caps, places only, Google's order, at most 20 rows. A row Mesita holds comes back as that place with its listing phone masked and the caller's own state on it (`mine`, `claimed_by`); archived places drop. A Google-only row comes back with its `google_place_id`, for "Add and claim".
- An empty `q`, while Show results on an empty query is on, lists Mesita places most reviewed first, read from Mesita alone: no Google call and no budget spent. Off, it answers none.
- Every Google search and preview first takes one slot of a per-account daily budget (`business_search_take`); over it the answer is 429 `search_budget`, "You've searched a lot today. Try again tomorrow."

## The Chat Agent

The Chat Agent's Name call (`nameGooglePlaces`) is one Text Search near the guest's point, kept only where Mesita holds the place, it is listed and active, and it clears the Active check, in Google's order, with each place's About. A Google failure reads as "not found" here, so Chat says it found none instead of showing an error. It also turns an area the guest names into a point with one Text Search (`chatAreaPoint`), an area before an establishment. A turn makes at most 4 of these searches. See [Chat agent](../chat-agent/README.md).

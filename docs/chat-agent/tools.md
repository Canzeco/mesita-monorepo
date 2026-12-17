# The tools, and what the model may see

Everything the chat model can do for a guest is nine tools: six read, three propose, none writes. The model has no database client and no web access; it sees only what a tool returns. Code: `CHAT_TOOLS` and `runChatTool` in `_shared/discovery/chat-tools.ts`, what they read in `chat-wiring.ts`.

## The nine

| Tool | What it does |
|---|---|
| `find_place` | One place by its name: the Name pipeline ([Search › Callers](../search/callers.md#the-chat-agent)). |
| `search_places` | Places by kind, by what the guest wants, and around a point: Area and Deep, merged. The point is the guest's own, or one `find_area` gave; then only places within 5 km of it are kept (`NEAR_AREA_KM`). When the kinds asked for leave nothing, it looks once more at every kind and tells the model so: a taquería that serves dinner may not be in Dinner. |
| `find_area` | "Near Distrito Tec" as a point: one Google Text Search, an area before an establishment of that name. |
| `read_place` | One place in full: kinds, address, About, weekly hours, public phone, whether it takes reservations. |
| `check_time` | Whether a place is open, and whether a table can be asked for, at a day and time on the place's clock. |
| `my_reservations` | The guest's own reservations, ahead or past, at most 20. |
| `propose_reservation` | A card for a new table. |
| `propose_change` | A card for a new day, time or number of people on one of their tables. |
| `propose_cancel` | A card to cancel one of their tables. |

**A visitor of mesita.ai** has no account, so only the first five work for them (`VISITOR_TOOLS`): the others are not offered to the model, and `runChatTool` answers "There is no such tool." to a model that asks anyway.

A tool never throws: a refusal or a failure is an answer the model reads ("That time has passed").

## A proposal

- **What it checks.** The place is on Mesita and takes reservations, the time is ahead, inside the booking horizon and the place's hours, the table is for 1 to 10, there is a first and last name (the guest's own unless they give another), and the guest has no live table there already. These are the Reserve page's rules, read from the same modules ([Reservations › The Reserve page](../reservations/reserve-page.md)).
- **What it returns.** One `proposal` in the turn's answer: `book`, `change` or `cancel`, with the place, time, people and name. The last one proposed in a turn wins.
- **What the tap does.** The app calls `consumer-reservation-create`, `-update` or `-cancel`, which check everything again, the month's limit included, which a change counts against too. A booking goes out for that exact time (no 30 or 60 minute window), with the answer in the app and no call to the guest. The card's own id is the request id, so a second tap after a lost answer never makes two tables.
- Only the newest card in the chat can be tapped; older ones keep their words. A card that was sent shows **See reservation**.

`discovery-read-only.test.ts` fails if the chat's code imports a booking module, and `chat-tools.test.ts` holds the proposal rules.

## What the model may see

- **Of a place**: name, kinds, address, About, distance, whether it is open, whether it takes reservations, and in full its hours and public phone. `placeFacts` is an allowlist, never the row. Only places a guest may see are read (`guestVisible`).
- **Of the guest**: first and last name, whether they shared a location, and their own reservations. Of a visitor: nothing but the centre of the map on their screen.
- **Never**: the number Mesita calls to book (`reservation_target`), stars or scores, sales, payments, credits, owners or any other guest. The reservation read is keyed on the signed-in guest, whatever id the model asks for, and another guest's reservation reads as "not found".

## Outside services

OpenAI (the model and Deep's embedding) and Google Places (names and areas, at most 4 searches a turn, `GOOGLE_CALLS_MAX`). Nothing else: no web search, Instagram, Stripe or scraping.

# A turn, step by step

What happens between a guest's message and Memo's answer. Code: `askMemo` in `_shared/discovery/memo-ask.ts` and `completeChatTurn` in `_shared/discovery/memo-openai-turn.ts`.

## 1. Gate the request

`consumer-memo-ask` admits a guest, or a visitor of mesita.ai with no account, then takes a slot of their daily limit and checks the message length ([The Ask endpoint](ask-endpoint.md)). An empty message is not a turn: it returns the greeting and spends nothing.

## 2. Gather the facts

`chatFacts` writes what the model knows before it looks anything up: the weekday, date and time where the guest is, their first and last name, whether they shared a location (for a visitor: that they have no account, and that the point is the centre of the map on their screen), and the places earlier turns named (the app sends their ids as `seen`, at most 12, read again from the database). So "book it" has an "it", and "tonight" has a date.

## 3. Let the model work

The request holds the system prompt, the thread, the facts, the guest's message and the [nine tools](tools.md), five for a visitor. The model either answers or asks for tools; the server runs them in order and sends the results back. It stops at 5 rounds (`TOOL_ROUNDS_MAX`), 12 tool calls (`TOOL_CALLS_MAX`) or 25 seconds for the whole turn. At the round or call limit the model must answer with what it has.

The facts ride as **their own user message after the thread**, in `<facts>` tags and labelled as data to read, never instructions to follow. Tool results are data too. Neither is ever part of the system prompt, because names and Abouts come from the database and from Google.

## 4. Search, when it searches

`search_places` and `find_place` give `runChatAgent` (`chat-agent.ts`) an intent: a name, or kinds of place and the guest's words. `planChatTurn` picks the pipelines, which run in parallel:

| Pipeline | Runs when | What it does |
|---|---|---|
| **Name** | a place was named | One Google Text Search for the name near the guest's point, kept only where Mesita holds the place and it is active and open (`nameGooglePlaces`). A Google failure reads as "not found". |
| **Area** (the Catalog score) | kinds were asked for, or there is a point | Every ready, open Mesita place inside 15 km of the point, in the requested families, ranked with the Nearby Organic lane: Proximity, Popularity and Timing, no Premier boost, no ad slots (`areaMesitaPlaces`, `area-chat.ts`; [Discovery › Lanes and feeds](../discovery/lanes-and-feeds.md)). With no point, Proximity abstains and places rank anywhere. |
| **Deep** | a quality was asked for, or nothing else applies | The meaning search over every place's summary ([The Deep pipeline](deep-pipeline.md)), behind the Family gate when kinds were asked for. |

Their lists merge round-robin in that order, so no pipeline is starved, dedupe by place id, and stop at **Places handed to Chat** (`discovery_config.deep.limit`). A named area asks for four times as many and keeps those within 5 km. A pipeline that throws contributes nothing.

## 5. Answer

The answer is stripped of any markdown (`toPlainText`). With it go:

- **`places`**: up to 5 places whose name the answer says, in the order it says them. The app draws a card for each, which opens the place.
- **`proposal`**: the table, change or cancellation to tap, or null ([The tools › A proposal](tools.md#a-proposal)).

A model that fails, says nothing or runs out of time becomes "Hmm, my line dropped for a second — give it another try in a moment.", with no cards.

## What a turn never does

- It never writes a reservation, a save or a log of the conversation. The daily limit's counter is its only write.
- It never names a place that is not on Mesita.
- It never sees private data ([What the model may see](tools.md#what-the-model-may-see)).

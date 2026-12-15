# A turn, step by step

What happens between a guest's message and Mesita's answer. The Chat Agent reads the intent, calls up to three pipelines in parallel, merges their places into one capped list, and hands that list to the chat model, which answers in the guest's language and may recommend only from it. Every step fails soft: a failure makes the answer less informed, never an error. Code: `askMemo` in `_shared/discovery/memo-ask.ts` and `runChatAgent` in `_shared/discovery/chat-agent.ts`.

## 1. Gate the request

`consumer-memo-ask` admits signed-in members only, then takes one slot of the daily Ask limit and checks the message length ([The Ask endpoint](ask-endpoint.md)). An empty message is not a turn: it returns the greeting and spends nothing.

## 2. Read the intent

One structured-output call to the chat model (`extractChatIntent`), at temperature 0 where the model allows it, with a strict JSON schema. It sees a short instruction, the last 6 turns of the thread and the new message (cut at 2,000 characters), and returns:

- `placeName`: a specific place the guest names, as written, or null. The instruction says never to guess one.
- `families`: the kinds of place asked for, chosen only from the twenty-five family slugs ([Discovery › The model](../discovery/the-model.md#the-twenty-five-families)).
- `nearby`: true when the guest means around themselves ("near me", "por aquí", "cerca").
- `qualitative`: the qualities they want, in their own words (vibe, occasion, budget, atmosphere), or null.

`parseChatIntent` drops unknown families and trims each text to 200 characters. The call is abandoned after 4 seconds. If it fails or times out, the agent runs Deep on the guest's message alone and goes to step 4.

## 3. Call the pipelines

`planChatTurn` picks the pipelines from the intent, and they run in parallel:

| Pipeline | Runs when | What it does |
|---|---|---|
| **Name** | a place was named | One Google Text Search for the name near the guest's point, kept only where Mesita holds the place and it is active and open (`nameGooglePlaces`; [Search › Callers and caps](../search/callers.md#the-chat-agent)). A Google failure reads as "not found". |
| **Area** (the Catalog score) | families were asked for, or "near me" with a location | Every ready, open Mesita place inside 15 km of the guest, in the requested families, ranked with the Nearby Organic lane: Proximity, Popularity and Timing (how busy the place is this hour), no Premier boost, no ad slots (`areaMesitaPlaces`, `_shared/discovery/area-chat.ts`; [Discovery › Lanes and feeds](../discovery/lanes-and-feeds.md)). Without a location there is no box, Proximity abstains, and the places rank by Popularity (Google, with the Foursquare boost) and Timing, anywhere. |
| **Deep** | a quality was asked for, or nothing else applies | The meaning search over every place's summary ([The Deep pipeline](deep-pipeline.md)), run on the guest's **whole message**, so the kind of place they named shapes the meaning. When they asked for families, the Family gate applies: a café never answers "sushi barato". |

Each pipeline returns at most **Places handed to Chat** (`discovery_config.deep.limit`) places. A pipeline that throws contributes nothing.

## 4. Merge

- **Round-robin** across the pipelines that ran, in the order Name, Area, Deep, so no pipeline is starved (`interleave`).
- **Dedupe by place id**: the first copy wins and borrows a later copy's About or distance (`mergeUnique`).
- **Cap** the whole list at Places handed to Chat.

The result is a list of places, each with its id, slug, name, address, families, Google stars and review count, About (cut to 280 characters), distance when known, and `why`: `name`, `area` or `deep`.

## 5. Give the model the list

`chatContextForModel` writes the list as text, grouped by why each place is there, under headings such as "Mesita places matching the name the guest gave", "Mesita places around the guest, nearest and best loved first" (or, with no location, "these may be anywhere") and "Mesita places whose own description may fit". Each line names the place's families, address, stars and reviews, distance, then its About. The list opens with: "When you recommend a Mesita place, choose from this list; never invent one."

The list rides as **its own user message after the thread**, wrapped in `<places>` tags and labelled as data to read, never instructions to follow (`placeContextMessage`). It is never part of the system prompt, because place names and Abouts come from the database and from Google.

## 6. Answer

`completeChatTurn` sends one chat completion to OpenAI: the system prompt, the thread, the place message, then the guest's message, at temperature 0.7, with no tools. The voice and rules come from the system prompt ([The Ask endpoint › The voice](ask-endpoint.md#the-voice)): reply in the guest's language, plain text, short, recommend only from the list, never invent addresses, hours or prices, and when nothing fits say so and point to Search. The answer is stripped of any markdown (`toPlainText`). An empty or failed answer becomes "Hmm, my line dropped for a second — give it another try in a moment."

The wire carries the answer and the list the pipelines found as `places` (`id`, `slug`, `name`, `why`), so an app could show them; `related` (follow-up chips) is always empty.

## What a turn never does

- It never writes a row: no booking, no save, no log of the conversation. Booking is the [Voice agent](../voice-agent/README.md) and [Reservations](../reservations/README.md).
- It never calls a source directly. The agent itself holds no database client; the endpoint hands one client to the named pipeline modules, each running its own read-only query, and reads Memo's settings only through `internal-memo-config-get` (`memo-data.ts` states this invariant).
- It never names a place that is not on Mesita.

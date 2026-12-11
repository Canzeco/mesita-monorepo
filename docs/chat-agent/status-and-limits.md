# Status and limits

The Chat Agent is complete on the server and unreachable from every guest screen. This page says exactly what is live, what is not, and the limits of what it can answer, so nobody mistakes a built feature for a shipped one or a missing feature for a bug.

## What is live

- `consumer-memo-ask` is deployed and answers signed-in members, with its daily limit ([The Ask endpoint](ask-endpoint.md)).
- Discovery's model marks the Deep pipeline `live: false` (`discovery-surface.ts`), so Admin › Discovery draws no controls for Deep or Chat, and their settings (`deep.limit`, `deep.minSimilarity`, `chat.prompt`) have no editor.

## What guests see

- **Phone**: the **AI** button at the right end of the Search bar (`apps/mobile/src/features/discovery/components/search-header.tsx`) opens an "Ask AI" window that says Ask AI is coming in the next version. Nothing is sent.
- **mesita.ai**: on small screens the bar's AI button ("Ask AI, in the Mesita app") links to the app's download page; from medium screens up the bar shows only the search field. Every web visitor is signed out, and Ask needs a member.
- No screen in any app calls `consumer-memo-ask` today.

## What it cannot do

- **Names Mesita places only.** A place not on Mesita is never recommended, even when the guest names it; the model is told to say so and point to Search.
- **No time of day.** The intent has no "tonight" or "open now", and the model is told never to claim a place is open. Timing ranking is Home's ([Discovery › The score › Timing](../discovery/the-score.md#timing)).
- **No events.** Mesita Social Search has no engine.
- **No web.** No source searches the open web, and the model has no tools.
- **No memory across sessions.** The server stores no conversation; the app owns the thread.
- **No actions.** It cannot book, save, buy or pay. Booking by phone is the [Voice agent](../voice-agent/README.md).
- **No follow-up chips.** `related` is always empty.
- **Mesita's own vocabulary** (what a voucher is, how Pay works) is not a source either: the model knows only its prompt and the place list. A curated house-knowledge tool is not built.

## Known trade-offs

- **Every turn resends the whole thread**, so long conversations cost more per turn. The only cap is the 120,000-character fuse that drops the oldest turns.
- **The area read ranks in TypeScript** after walking up to 10 pages of 1,000 places in the 15 km box by id, unlike Home and the Map, which rank in SQL ([Discovery › Known limits](../discovery/known-limits.md)).
- **The intent read can be dropped** after 4 seconds; the turn then runs Deep on the message alone, which loses a named place or "near me".

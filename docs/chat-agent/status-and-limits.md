# Status and limits

What is live in Memo, where a guest finds it, and what it cannot answer, so nobody mistakes a missing feature for a bug.

## Where it is

- **Phone**: a black **Memo** button beside Search's bar opens the chat (`/ask`, `features/ask/screens/ask-screen.tsx`). It hides while the bar is open. Old `/search/chat` and `/discover/chat` links open it too. It wears the web panel's look ([Memo on the web](../guest-web/memo.md)), under the app's own header, with a fourth question, My reservations. Its open place comes from the last map the guest looked at, with no request of its own. When Memo puts a table on a card, the places become rows, so one button is left.
- The thread lives on that screen only: leaving it ends the conversation. The app resends the last 24 turns.
- **mesita.ai**: a black **Memo** button beside Discover's search field, at every width ([Memo on the web](../guest-web/memo.md)). Every web visitor is signed out, so it finds places and checks hours, and never books.
- **By phone call**: Memo is not on the phone line. Mesita Line's Inbound from Any is its own agent: a guest calling from their account's verified number books a table (found by Memo's name search), hears their tables and cancels one, and anyone else can book ([Guest calls in](../voice-agent/guest-calls-in.md)).
- Discovery's model still marks the Deep pipeline `live: false` (`discovery-surface.ts`), which only means Admin › Discovery draws no controls for it: they are on Admin › Configurations › Memo.

## What it cannot do

- **Names Mesita places only.** A place not on Mesita is never recommended, even when the guest names it.
- **No free tables.** Mesita does not know a place's availability. It checks the hours; the place answers the call.
- **No payments, credits, vouchers or Social.** It points the guest to the app's own pages.
- **No events, no open web.**
- **No seating choice and no time window** on a table booked from a card; the Reserve page has both.
- **No follow-up chips.** `related` is always empty.

## Known trade-offs

- **Every turn resends the thread**, so long conversations cost more per turn.
- **A turn may make several model calls**, one per round of tools. The daily limit counts turns, not calls.
- **A slow turn is cut at 25 seconds** and answers with the "line dropped" sentence; the app itself waits 30.
- **The area read ranks in TypeScript** after walking up to 10 pages of 1,000 places in the 15 km box by id, unlike Home and the Map, which rank in SQL ([Discovery › Known limits](../discovery/known-limits.md)).

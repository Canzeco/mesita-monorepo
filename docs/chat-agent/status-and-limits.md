# Status and limits

What Memo can do, where a guest finds it when it is open, and what it cannot answer, so nobody mistakes a missing feature for a bug.

**Hidden today** (MESITA-7217): `MEMO_OPEN` is false in both guest apps, so neither Memo button below is drawn and `/ask` goes to Search ([Chat agent](README.md)). This page describes Memo when it is open.

## Where it is

- **Phone**: a black **Memo** button beside Search's bar opens the chat (`/ask`, `features/ask/screens/ask-screen.tsx`). It hides while the bar is open. Old `/search/chat` and `/discover/chat` links open it too. It wears the web panel's look ([Memo on the web](../guest-web/memo.md)), under the app's own header, with a fourth question, My reservations. Its open place comes from the last map the guest looked at, with no request of its own. When Memo puts a table on a card, the places become rows, so one button is left. It wears the design system (MESITA-7624): the guest's words a grey bubble on the 16 corner, the field a 16-corner box with `shadow-card` and a round pink send with a dark arrow (the system's main action), the place card's See place and Reserve the system's 50pt capsules (grey; pink with dark words), rows split by `separator` hairlines, every gap and corner on the system's scale.
- The thread lives on that screen only: leaving it ends the conversation. The app resends the last 24 turns.
- **mesita.ai**: a black **Memo** button beside Discover's search field, at every width ([Memo on the web](../guest-web/memo.md)). Every web visitor is signed out, so it finds places and checks hours, and never books.
- **By phone call**: not built. The voice agents only handle a reservation already made ([Voice agent](../voice-agent/README.md)).
- Discovery's model marks the Deep pipeline `live: false` (`discovery-surface.ts`), rightly: Memo is its only caller and Memo is hidden. The mark switches nothing off, as no code outside its test reads it; set it to true, with its test, when `MEMO_OPEN` is. Deep's controls are on Admin's Memo page (`/memo-config`).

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

# Memo chat

**State: built, switched off.** The switch is `MEMO_OPEN`.

## What it is

**A chat with Memo, Mesita's AI, to decide where to eat.** A black Memo button sits beside the search bar, in the phone app and on mesita.ai. The guest writes in their own words: "tacos near me", "what's open now?", "book a table for two tomorrow at 9". Memo answers with places on Mesita, checks their hours and prepares the table.

Memo is the agent's name. Mesita is the app, and also the voice that phones restaurants.

## How it works

### A guest in the phone app

1. Opens the chat and sees four simple questions: near me, open now, book a table, my reservations. Below them, a place open around here.
2. Asks. Memo answers in a few sentences, with one large place card and the others as rows.
3. To book, change or cancel, Memo puts a card on the screen. **Only the guest's tap on it sends anything.** Then Mesita calls the restaurant, as for any reservation.
4. Leaves, and the conversation is gone. Nothing is saved.

### A visitor on mesita.ai

Has no account. Memo finds places and checks hours, using the centre of the map on the screen. It shows three questions, and it never books: the Reserve button opens the app.

### The place

Nothing changes. It gets an ordinary call for a table.

## What it cannot do

- It does not know which tables are free. It knows the hours; the restaurant answers the call.
- It never recommends a place that is not on Mesita.
- It cannot help with credits, vouchers, payments or Social. It points to the right page.
- It knows no events, and it does not search the web.
- It forgets the conversation when the guest leaves.

## What exists today

All of it, hidden:

- **The switch:** `MEMO_OPEN` in `lib/memo-open.ts`, one copy in `apps/mobile/shared/src/` and one in `apps/web-landing/src/`. While it is false there is no button, and `/ask` goes to Search.
- **One function,** `consumer-memo-ask`. It keeps no conversation: the app sends the last 24 turns each time. A slow answer is cut at 25 seconds.
- **Nine tools.** Six read, three prepare a card, none writes. A visitor has five of them. The code is in `supabase/supabase/functions/_shared/discovery/`, starting at `memo-ask.ts` and `chat-tools.ts`.
- **The screens:** `apps/mobile/shared/src/features/ask/`, and `MemoPanel.tsx` in `apps/web-landing`.
- **Its settings:** Admin › Configurations › Memo holds its voice and how it searches. Admin › Models holds its AI model. Admin › System › Limits holds how many questions a person may ask in a day; a visitor has 15, and all visitors together 500.
- **Outside services:** OpenAI for the answers, Google Places for names and areas.

The mechanics are in [Chat agent](../docs/chat-agent/README.md) and [Memo on the web](../docs/guest-web/memo.md). The drawing is [Diagrams › Memo](../diagrams/memo.md).

## What is missing

Nothing stops it from being switched on. These would make it better:

- Saved conversations.
- Free tables, which needs places to share them.
- Choosing inside or outside, or a range of hours, from the card. The Reserve page has both.
- Answers about credits and vouchers.
- Questions offered after an answer. The field for them exists and is always empty.
- A measure of its answers: how often it helps a guest choose a place, and what it costs.

## Why it waits

It is out of the MVP (Pato, 2026-12-17). The app already finds places with Home, Search and the map, and books with Reserve. The chat is a second way to do the same, and each question costs money. With few places in a city, its honest answer is often that there is nothing near.

## When to bring it back

When a city has enough places that choosing is the hard part. **Suggestion:** open it on mesita.ai first. A visitor's chat cannot book, its cost has a daily ceiling, and no new build of the app is needed.

## Steps to bring it back

1. Ask it twenty real questions in the city where it will open, in Spanish and in English. Read every answer.
2. Check the daily limits, and what a day at the limit would cost.
3. Check that its settings on Admin still say what Mesita wants.
4. Set `MEMO_OPEN` to true in both files. The website changes on merge; the phone needs a new build.
5. Remove the "not in the MVP" notes in its Docs, and delete this file.

## Open questions

- Does it open in both places at once, or on the website first?
- Is it free for every guest, or does [Mesita One](mesita-one.md) raise its daily limit?
- Should Memo and [Mesita Line](mesita-line.md) become one agent, the same by text and by voice? Today they are two, and Memo is not on the phone line.
- Should a conversation be saved? It helps the guest, and it is more personal data to protect.

## Where the detail lives

[Chat agent](../docs/chat-agent/README.md) · [Its tools](../docs/chat-agent/tools.md) · [Its limits](../docs/chat-agent/status-and-limits.md) · [Search](../docs/search/README.md) · [MCP connector](mcp-connector.md), which would give the same tools to the guest's own assistant.

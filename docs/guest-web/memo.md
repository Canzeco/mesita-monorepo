# Memo on the web

**Hidden today: Memo chat is not in the MVP** (Pato, 2026-12-17, MESITA-7217). `MEMO_OPEN` is false in `lib/memo-open.ts`, so Discover draws no button and no chat. This page is how it works when it is open.

The chat on [Discover](discover.md): where it opens, what a visitor with no account can do in it, and its limits. How Memo thinks is [Chat agent](../chat-agent/README.md).

The black **Memo** button right of the search field, at every width, opens a chat with Memo (`MemoPanel.tsx`, its start and place cards in `MemoCards.tsx`, MESITA-7170). From `md` the chat takes the places column's spot, so the map stays in view; below `md` it covers the screen. The button, the ✕ and Escape close it; the conversation stays until the page is left or reloaded, and nothing is saved.

- **The start** (MESITA-7184): "What do you feel like?", three simple questions in one card of rows (What's near me? · What's open now? · Book a table), only ones Mesita has the data to answer, and under them **Open around here**: the first place on the loaded map that is open now and has a photo. None open, no card.
- **An answer** reads from its question down. Its first place is one large card: photo, kind and address, Open or Closed with the hour, then See the place and, where Mesita can ask for a table, Reserve. The other places are rows of one card. + at the top starts over.
- Enter sends; Shift+Enter starts a new line. The question goes out with the map's centre, which is what "around here" means: the web never asks where the visitor is.
- **What a visitor can do:** find places and check a day and time against a place's hours. Memo never books here and has no reservations to read: each place it names opens its page, and **Reserve** on the large card opens the app's modal.
- **The limits** are a visitor's own, smaller than a member's ([The Ask endpoint](../chat-agent/ask-endpoint.md)). Past one, the chat says so and offers the app. Any failure puts the words back in the field to send again.

# Memo on the web

The chat on [Discover](discover.md): where it opens, what a visitor with no account can do in it, and its limits. How Memo thinks is [Chat agent](../chat-agent/README.md).

The black **Memo** button right of the search field, at every width, opens a chat with Memo (`MemoPanel.tsx`, MESITA-7170). From `md` the chat takes the places column's spot, so the map stays in view; below `md` it covers the screen. The button, the ✕ and Escape close it; the conversation stays until the page is left or reloaded, and nothing is saved.

- It opens with Memo's hello and three questions to tap. Enter sends; Shift+Enter starts a new line. The question goes out with the map's centre, which is what "around here" means: the web never asks where the visitor is.
- **What a visitor can do:** find places and check a day and time against a place's hours. Memo never books here and has no reservations to read: each place it names comes as a card that opens the place, with a **Reserve** button that opens the app's modal.
- **The limits** are a visitor's own, smaller than a member's ([The Ask endpoint](../chat-agent/ask-endpoint.md)). Past one, the chat says so and offers the app. Any failure puts the words back in the field to send again.

# Memo

Memo is Mesita's AI agent in the guest app. On mesita.ai a visitor with no account talks to it too, to find a place and check its hours; the table is asked for in the app. In the app a guest writes, Memo finds the place and prepares the table, and the guest's tap sends it.

**Diagrams:** [memo.mmd](memo.mmd), a chat from the first message to the place's answer, and [memo-agent.mmd](memo-agent.mmd), the nine tools and what they reach.

| On the card | The button | What it calls |
| --- | --- | --- |
| New reservation | Reserve | `consumer-reservation-create` |
| Change your reservation | Change reservation | `consumer-reservation-update` |
| Cancel your reservation | Cancel reservation | `consumer-reservation-cancel` |

- Memo never books, changes or cancels by itself: without the tap nothing is sent.
- Only the newest card can be tapped.
- While Reservations is off ([Capabilities](../admins/capabilities.md)) there is no New reservation card; changing or cancelling a table already booked works as always.
- A sent card becomes a normal [reservation](reservation.md), with the same limits as the Reserve page.
- The chat lives on its screen: leaving it ends the conversation, the reservation stays.

Docs: [Chat agent](../chat-agent/README.md) · [The tools, and what the model may see](../chat-agent/tools.md)

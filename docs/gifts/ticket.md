# The gift ticket

Every gift is a ticket with one of three statuses, shown as one coloured box at the right of its row on the guest's Tickets, the place's Gifts page and the web link card. The statuses come from the ticket catalog (`packages/place-profile/src/lib/ticket-catalog.ts`, copied to `_shared/tickets/catalog.ts`; `giftTicketStatus` reads a `wallet_gifts` row); how every ticket type works is [Tickets](../tickets/README.md).

```mermaid
flowchart LR
  SEND["Send: credit leaves the sender"] --> SENT["SENT: no friend has taken it yet"]
  SENT -->|"the friend takes it"| RECEIVED["RECEIVED: the friend has the credit"]
  SENT -->|"the sender takes it back"| BACK["TAKEN BACK"]
```

| Status | Stored as | Colour | When |
| --- | --- | --- | --- |
| Sent | `open` | Amber | Sent, and no friend has taken it; the sender can take it back |
| Received | `claimed` | Green | The friend has the credit, Available at once; final |
| Taken back | `taken_back` | Grey | The sender took it back; the credit returned to them; final |

A gift has no hold status of its own: the friend's credit lands the moment they take it.

**One list, and the row says which way it went.** There are only gifts, never "gifts in" and "gifts out" (Pato, 2026-12-28, MESITA-8115). The guest's Tickets and Mesita Business draw the same row:

| Left | Middle | Right |
| --- | --- | --- |
| Who sent it: face and name | The amount over an arrow that points right, to whoever keeps the credit | Who has it: face and name |

- The guest's own side reads "You". On the phone the amount has a minus when the guest sent it and a plus when they received it, once taken.
- While nobody has taken it, the right side is an empty dashed circle and "Nobody yet". A gift taken back keeps the empty circle.
- Under the arrow goes the place's name, because a gift is worth something only there. Mesita Business shows the date instead: the place is already known.
- The amount sits in a pill in the status's colour, with the status in words under the place. Take back is a button under the sender's own open link. Open gifts come first.
- A screen reader hears one sentence: who, to whom, how much, where, status.

The phone's rows come from `giftTickets` in `features/settings/wallet-lines.ts`; the names and photos from the wallet read's `sender` and `recipient`. The wallet's movements call both sides "Gift", and the sign gives the direction. The gift screen (`features/settings/screens/gift-screen.tsx`) shows the same status with its steps, in the one ticket design ([Ticket pages](../tickets/ticket-steps.md)). A voucher bought for a friend is a voucher, not a gift.

**On the web** the link card at `mesita.ai/g/<key>` draws the same three statuses in the same colours ([Gift links](gift-links.md)).

**Limits shown on the ticket's flow.** A guest keeps at most 10 open (Sent) links at one place (`GIFT_MAX_OPEN`). One more send answers 409 `too_many_open` with `max_open`, and the phone's refusal names that number ("You have {{max}} links waiting here. Take one back first."), never one of its own; an answer without `max_open` reads "too many links" instead.

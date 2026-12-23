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

**The row.** On the phone (`giftTickets` in `features/settings/wallet-lines.ts`) open gifts come first. Each row names the place, says who the gift is with from where the guest stands ("From Ana", "Waiting for a friend", "To Ana", "Sent"), the amount with a minus for the sender and a plus for the recipient once taken, and a Take back action on the sender's own open link. The gift screen (`features/settings/screens/gift-screen.tsx`) shows the same status with its steps, in the one ticket design ([Ticket pages](../tickets/ticket-steps.md)).

**On the web** the link card at `mesita.ai/g/<key>` draws the same three statuses in the same colours ([Gift links](gift-links.md)).

**Limits shown on the ticket's flow.** A guest keeps at most 10 open (Sent) links at one place (`GIFT_MAX_OPEN`). One more send answers 409 `too_many_open` with `max_open`, and the phone's refusal names that number ("You have {{max}} links waiting here. Take one back first."), never one of its own; an answer without `max_open` reads "too many links" instead.

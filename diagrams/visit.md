# Visit

A visit is one bill paid at the table with Pay Bill. It must end within 10 minutes of the scan.

## The ticket

```mermaid
stateDiagram-v2
  state "In progress" as P
  [*] --> P: the waiter scans the guest's QR
  P --> Completed: the bill is paid
  P --> Cancelled: it ended unpaid, with a reason
  Completed --> [*]
  Cancelled --> [*]
```

## Inside In progress

```mermaid
flowchart TD
  QR["The guest shows the QR"] -->|"the waiter scans it"| OPEN["Amount: the waiter types bill and tip"]
  OPEN -->|"Send"| SENT["Method: the guest picks how to pay"]
  SENT -->|"Wrong amount"| OPEN
  SENT -->|"credits that cover it all"| PAID["Receipt: Completed"]
  SENT -->|"a saved card"| CARD["The card is charged"]
  CARD -->|"goes through"| PAID
  CARD -.->|"refused"| SENT
  SENT -->|"cash or card terminal, then I paid"| WAIT["The waiter checks the money"]
  WAIT -->|"I received"| PAID
  WAIT -.->|"Not yet"| SENT
  OPEN -.-> END["Cancelled"]
  SENT -.-> END
  WAIT -.-> END
```

It ends Cancelled when the guest or the waiter cancels, the guest says it is not their bill, one side goes silent on its turn, or the 10 minutes run out. A card payment already going through always finishes.

- At the table the order is fixed: the guest's **I paid**, then the waiter's **I received**.
- Credit pays the bill first, never the tip. It is held at I paid and spent only when the bill is paid.
- Stored in `pay_bills.status`: `open`, `sent`, `declined`, `accepted`, `paid`, `cancelled`, `expired`. The ticket's status is read from it, never stored.

Docs: [How a bill is paid](../docs/pay-bill/pay-is-waiter-led.md) · [The visit ticket](../docs/pay-bill/visit-ticket.md)

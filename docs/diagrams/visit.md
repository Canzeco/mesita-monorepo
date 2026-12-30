# Visit

A visit is one bill paid at the table with Pay Bill. It must end within 10 minutes of the scan.

## The ticket

**Diagram:** [visit.mmd](visit.mmd). One bill paid at the table with Pay Bill: it starts when the waiter scans the guest's QR and ends Completed or Cancelled.

## Inside In progress

**Diagram:** [visit-paying.mmd](visit-paying.mmd). The steps inside In progress: the waiter types the bill and tip, the guest picks how to pay, and the money is checked.

It ends Cancelled when the guest or the waiter cancels, the guest says it is not their bill, one side goes silent on its turn, or the 10 minutes run out. A card payment already going through always finishes.

- At the table the order is fixed: the guest's **I paid**, then the waiter's **I received**.
- A place whose Partner account is not active yet, or ended, takes no Pay Bill, cash included: no visit starts there. When it ends, a bill already sent is refused when the guest accepts it ([Partner account](commerce-account.md)).
- Credit pays the bill first, never the tip. It is held at I paid and spent only when the bill is paid.
- Stored in `pay_bills.status`: `open`, `sent`, `declined`, `accepted`, `paid`, `cancelled`, `expired`. The ticket's status is read from it, never stored.

Docs: [How a bill is paid](../pay-bill/pay-is-waiter-led.md) · [The visit ticket](../pay-bill/visit-ticket.md)

## A visit with a Rewards part

The ticket drawn here is the bill's, and paying it writes nothing outside the money tables: since MESITA-8192 a paid bill counts nothing on a [Rewards](../rewards/README.md) card.

# Visit

A visit is one bill paid at the table with Pay Bill. It must end within 10 minutes of the scan.

## The ticket

**Diagram:** [visit.mmd](visit.mmd). One bill paid at the table with Pay Bill: it starts when the waiter scans the guest's QR and ends Completed or Cancelled.

## Inside In progress

**Diagram:** [visit-paying.mmd](visit-paying.mmd). The steps inside In progress: the waiter types the bill and tip, the guest picks how to pay, and the money is checked.

It ends Cancelled when the guest or the waiter cancels, the guest says it is not their bill, one side goes silent on its turn, or the 10 minutes run out. A card payment already going through always finishes.

- At the table the order is fixed: the guest's **I paid**, then the waiter's **I received**.
- A place whose Merchant account is not active yet, or ended, takes no Pay Bill, cash included: no visit starts there. When it ends, a bill already sent is refused when the guest accepts it ([Merchant account](commerce-account.md)).
- Credit pays the bill first, never the tip. It is held at I paid and spent only when the bill is paid.
- Stored in `pay_bills.status`: `open`, `sent`, `declined`, `accepted`, `paid`, `cancelled`, `expired`. The ticket's status is read from it, never stored.

Docs: [How a bill is paid](../pay-bill/pay-is-waiter-led.md) · [The visit ticket](../pay-bill/visit-ticket.md)

## A visit with a Rewards part

The ticket drawn here is a visit's **bill** part. With [Rewards](../rewards/README.md), a visit is the umbrella: one guest at one place on one day, with a reward part (a scan counted on the card, or a full card given), a bill part, or both. Since One QR (MESITA-8039) a paid bill counts the reward part by itself: Completed also counts the day's visit on the guest's card, after the payment and never in its way. The reward part has no states of its own to draw: a scan counts or it does not. Nothing above changes, and `pay_bills` is not touched ([The Rewards model](../rewards/model.md)).

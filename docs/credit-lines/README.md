# Balance limit

A place's **balance limit** is the most prepaid balance its guests can hold there at one moment. When a guest buys a voucher, the place takes the money now and owes the guest that balance to spend later; Mesita caps the debt so a place cannot sell more than it can honour. The limit caps the balance, never the total sold: when a guest spends, the room comes back. What guests hold right now is the place's **outstanding**; the room left to sell is **capacity**, the limit minus the outstanding. A place with no live limit sells nothing.

It is not credit, and no screen a place reads calls it that (Pato, 2026-12-18, MESITA-7407). The code and the tables keep their older name, *credit line*: `place_credit_lines`, `business-credit-line-*`, this folder and the route `/credit-lines`. "Line" below is one stored row; the limit is the sum of the live ones.

## Two capacities

A line has a **kind**, set when it is stored and never changed (MESITA-7712):

- **standard** is the balance limit this page describes, **Prepaid capacity** to owners and Admin (MESITA-7752): room for the credit a place sells to its guests. Every line before kinds existed is standard, and so is every request that names no kind.
- **special** is **Growth capacity**, the limit of Mesita Capital (MESITA-8056; it read Mesita Capital before): room for credit Mesita pays the place for up front, a [Mesita Capital](mesita-capital.md) purchase. It is built and off: no advance exists and nothing sells under it.

Each kind is requested, reviewed and put live on its own, through the same steps and under its own terms. One request of each kind may wait at once. A decision on one never changes the other. The balance limit counts standard lines only, so Mesita Capital never lets a place sell more of its own credit ([Capacity](capacity.md#two-kinds-of-line)).

A place cannot ask for Growth capacity yet: the flag `mesita_capital` is off, and a special request answers 404 `not_available` ([Feature flags](../operations/feature-flags.md)). Staff can still grant it on Admin's door, which is how a pilot starts. Until the flag is on no screen offers it.

## Three steps

On Business › Partner, the owner:

1. **Signs the Partner agreement**, which opens the [Partner account](commerce-accounts.md), always first. The text names no amount ([Sign the Partner agreement](sign-the-commerce-account.md)).
2. **Connects Stripe** ([Stripe Connect](../stripe-connect/README.md)).
3. **Requests capacity**, in two rows: Prepaid capacity, required, US$1,000 or US$10,000 in one click ([Request a balance limit](request-a-credit-line.md)), then waits inside the same step while Mesita approves it on Admin › Approvals ([Approvals](staff-decision.md)). Mesita Capital is the second row, optional, only while its flag is on. Steps 2 and 3 go in either order. Until 2026-12-22 the wait was a fourth step (MESITA-7661).

The limit is **live** once Mesita approved it and Stripe takes payments, whichever comes last, with no further click.

## It only grows

While the Partner account is open, a limit never goes down: not by the owner, not by staff. A place with a live limit can ask for a higher one, up to US$100,000. It ends only with the account, and the next account starts from zero. To slow a place down, Mesita or the owner switches its selling off ([Turning offers on](../offers/turning-offers-on.md)).

Everything lives in the open Partner account: the acceptance, the limit and the balance guests hold. Each branch is its own place with its own limit. Every line and purchase belongs to one Stripe mode, test or live, and the two never mix.

## Topics

- [Partner accounts](commerce-accounts.md)
- [Sign the Partner agreement](sign-the-commerce-account.md)
- [Request a balance limit](request-a-credit-line.md)
- [Approvals](staff-decision.md)
- [Capacity](capacity.md)
- [Mesita Capital](mesita-capital.md): what Mesita paid a place ahead, and its doors (built, off)
- [The payee of an advance](advance-payee.md): who was paid, and who reads the amounts
- [Terminate a Partner account](terminate-a-commerce-account.md)
- [Pay the debt of an ended account](pay-the-debt.md)
- [In collection](collection.md)

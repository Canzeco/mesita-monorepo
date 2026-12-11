# Credit lines

A credit line is how much prepaid credit Mesita lets a place owe its guests. When a guest buys a voucher, the place takes the money now and owes the guest credit to spend later; Mesita caps that debt so a place cannot sell more credit than it can honour. The cap is the place's **limit**: the sum of its live credit lines. What the place owes right now is its **outstanding**. The room left to sell is **capacity**, the limit minus the outstanding. A place with no live line has a limit of zero and sells nothing.

A place reaches its first line in three steps, all on Business › Payments: it connects its own Stripe account ([Stripe Connect](../stripe-connect/README.md)), its owner signs the **Credit Account** (the credits agreement, once per place), and the owner requests a line from a fixed catalog of US-dollar sizes, answering a short questionnaire and signing the line's terms in the same click. Mesita staff approve or reject each request by hand on Admin › Credit lines. An approved line is live at once, and the place's offers can go on sale ([Offers](../offers/README.md)).

Lines are signed in US dollars but held in the place's own currency: the peso amount is fixed at signing at that day's ECB rate and never changes. Lines are revolving: a sale draws on the oldest line with room, and a spend or refund repays the oldest line that is owed. Every line and every purchase belongs to one Stripe mode (test or live), and the two never mix.

## Topics

- [Sign the Credit Account](sign-the-credit-account.md)
- [Request a credit line](request-a-credit-line.md)
- [Staff decide a request](staff-decision.md)
- [Capacity](capacity.md)

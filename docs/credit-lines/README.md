# Credit lines

A credit line is how much prepaid credit Mesita lets a place owe its guests. When a guest buys a voucher, the place takes the money now and owes the guest credit to spend later; Mesita caps that debt so a place cannot sell more credit than it can honour. The cap is the place's **limit**: the sum of its live credit lines. What the place owes right now is its **outstanding**. The room left to sell is **capacity**, the limit minus the outstanding. A place with no live line has a limit of zero and sells nothing.

All of it lives in the place's **Commerce account**: the signature, the lines and the credit guests hold. A place may have several over time and one open at a time, and only the open one counts; a new owner goes on with the same one ([Commerce accounts](commerce-accounts.md)).

A place reaches its first line in three steps, all on Business › Commerce: it connects its own Stripe account ([Stripe Connect](../stripe-connect/README.md)), its owner signs the **Credit Account** (the credits agreement, once per Commerce account), and the owner requests a line from a fixed catalog of US-dollar sizes, answering a short questionnaire. The Credit Account is the one signature: a request signs nothing. A future text can also ask for a [guarantor](the-guarantor.md), one person who signs beside the owner; the one in force does not. Mesita staff approve or reject each request by hand on Admin › Credit lines. The owner then accepts the approved amount with one recorded click, and only then is the line live and the place's offers can go on sale ([Offers](../offers/README.md)). Whether that click is legally enough is the lawyer's question; the click ships meanwhile.

Lines are sized in US dollars but held in the place's own currency: the local amount is fixed on the day the owner accepts the line, at that day's ECB rate, and never changes. Lines are revolving: a sale draws on the oldest line with room, and a spend or refund repays the oldest line that is owed. Every line and every purchase belongs to one Stripe mode (test or live), and the two never mix.

## Topics

- [Commerce accounts](commerce-accounts.md)
- [Terminate a Commerce account](terminate-a-commerce-account.md)
- [Pay the debt of an ended account](pay-the-debt.md)
- [In collection](collection.md)
- [Sign the Credit Account](sign-the-credit-account.md)
- [The guarantor](the-guarantor.md)
- [Request a credit line](request-a-credit-line.md)
- [Staff decide a request](staff-decision.md)
- [Accept a credit line](accept-a-credit-line.md)
- [Capacity](capacity.md)

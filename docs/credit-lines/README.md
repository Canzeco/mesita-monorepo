# Credit lines

A credit line is how much prepaid credit Mesita lets a place owe its guests. When a guest buys a voucher, the place takes the money now and owes the guest credit to spend later; Mesita caps that debt so a place cannot sell more credit than it can honour. The cap is the place's **limit**: the sum of its live credit lines. What the place owes right now is its **outstanding**. The room left to sell is **capacity**, the limit minus the outstanding. A place with no live line has a limit of zero and sells nothing.

All of it lives in the place's **Commerce account**: the signature, the lines and the credit guests hold. A place may have several over time and one open at a time, and only the open one counts; a new owner goes on with the same one ([Commerce accounts](commerce-accounts.md)).

A place reaches its first line in two steps, both on Business › Commerce: its owner signs the **Commerce agreement**, once per Commerce account, and then connects its own Stripe account ([Stripe Connect](../stripe-connect/README.md)). The signature brings **US$10,000 of credit**, live as soon as Stripe takes payments (Pato, 2026-12-17, MESITA-7239): no size to pick, no questionnaire, no approval. Each branch is its own place, so each has its own US$10,000. A future text can also ask for a [guarantor](the-guarantor.md), one person who signs beside the owner; the one in force does not.

**Asking for more credit is switched off** (the flag `credit_requests`). The request, Mesita's decision and the owner's acceptance are built and wait in [the future folder](../../future/credit-requests.md). Today a place gets more only when Mesita grants it by hand on Admin › Credit lines.

Lines are sized in US dollars but held in the place's own currency: the local amount is fixed on the day the owner signs the Commerce agreement (or accepts a requested line), at that day's ECB rate, and never changes. Lines are revolving: a sale draws on the oldest line with room, and a spend or refund repays the oldest line that is owed. Every line and every purchase belongs to one Stripe mode (test or live), and the two never mix.

## Topics

- [Commerce accounts](commerce-accounts.md)
- [Terminate a Commerce account](terminate-a-commerce-account.md)
- [Pay the debt of an ended account](pay-the-debt.md)
- [In collection](collection.md)
- [Sign the Commerce agreement](sign-the-commerce-agreement.md)
- [The guarantor](the-guarantor.md)
- [Request a credit line](request-a-credit-line.md)
- [Staff decide a request](staff-decision.md)
- [Accept a credit line](accept-a-credit-line.md)
- [Capacity](capacity.md)

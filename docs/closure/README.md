# Closure

Closure is how Mesita handles a place that stops trading while its guests still hold credit there. The credit a guest bought is the place's debt to that guest, so when a place closes for good, Mesita stops all new sales, works out what the place owes, refunds each guest's unspent money to their card from the place's Stripe balance, and asks the owner to pay the rest. Everything after the close is done by a staff member, by hand, one step at a time: Pato's rule is do not automate.

Three words matter. **Disabled** is a place that is switched off (often automatically, when Google reports it closed): it sells nothing and its guests cannot spend there, but no money moves and its guests' credit stays valid. **Closed** is a deliberate staff action on Admin › Places › Credit Lines › All places that stamps the place closed and locks its sales off. **Reopen** undoes a close. The **statement** is the live list of what a place owes and to whom; the **closure refund** is the per-guest button on a closed place's statement.

## Topics

- [Closing a place](closure.md)
- [The closure refund](closure-refund.md)
- [Negative Stripe balances](negative-balances.md)
- [Staff procedures](procedures.md)

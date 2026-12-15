# Closure

Closure is how Mesita handles a place that stops trading while its guests still hold credit there. That credit is the place's debt to its guests. When a place closes for good, staff close it in Admin, which hides it and stops its sales, then open one **refund ticket**: the place pays Mesita in money what its guests' credit is worth, and Mesita pays each guest. Both payments are bank transfers made by a person. Pato's rule is to do things that do not scale: Mesita records each transfer and moves no money itself.

Five words matter. **Disabled** is a place switched off, often by Google's word: it is hidden and sells nothing, and its guests' credit stays valid. A **report** is a guest saying, from the place's three dots, that it closed; it changes nothing until staff check. **Closed** is a staff decision that stamps the place closed, hides it and locks its sales off. **Reopen** undoes a close. The **refund ticket** settles what a closed place owes, one ticket per place.

All of it lives on Admin › Places › Credit Lines › **Closures**, in order: Places to check, Closed places, Refund tickets.

## Topics

- [Finding out a place closed](finding-out.md)
- [Closing a place](closure.md)
- [The refund ticket](refund-ticket.md)
- [Negative Stripe balances](negative-balances.md)

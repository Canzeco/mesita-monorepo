# Stripe Connect

Every place that sells on Mesita is paid through its own Stripe account. Mesita runs a Stripe Connect platform (a US account); each place gets a connected account under it, filled in on Stripe's own hosted onboarding. When a guest buys a voucher, pays a bill or wins a bid, the card is charged directly on the place's account: the restaurant is the merchant of record and receives the money, less Mesita's fee, which the charge carries to Mesita as Stripe's application fee once `money_config.collect_fee` is on ([Charging](charging.md)). Mesita never holds the guest's money and handles no identity documents. One payment goes the other way: a place pays the debt of an ended Commerce account to Mesita's own Stripe account, not through Connect ([Pay the debt](../credit-lines/pay-the-debt.md)).

Connecting Stripe is one of the three steps before a place sells: the Commerce agreement is signed first, and Stripe and the [balance limit](../credit-lines/README.md) request go in either order. An approved limit goes live once Stripe is ready. The key word is **ready** (`stripe_ready`): the place's account can charge cards in the current payments mode, and the place's current owner connected or confirmed it. Every surface that sells reads that one rule. Payments run in one of two Stripe modes, test or live, chosen by the server's environment; test and live never mix.

## The list staff read

Admin › Objects › Stripes (`/stripes`, `admin-stripes-list`; Pato, 2026-12-23, MESITA-7756) has one row per place that has a Stripe account in the payments mode now set. The account is the place's, so a place reads once however many [Commerce accounts](../credit-lines/commerce-accounts.md) it has had. Each row has:

- the place, whose name opens it in Mesita Business;
- the account's state, in the words of [Place states](../places/place-states.md);
- how many things Stripe asks for now;
- whether it charges cards, and whether payouts are on;
- the state of the place's newest Commerce account;
- the country, the day it was created and its `acct_…`.

The ones that need someone come first: Restricted, Action needed, Payouts paused, New owner, Onboarding, In review, then Connected. The page shows what Stripe last reported and never asks Stripe. It only reads: the owner connects, finishes or changes the account in Mesita Business.

## Topics

- [Connect Stripe](connect-stripe.md)
- [Charging a guest](charging.md)

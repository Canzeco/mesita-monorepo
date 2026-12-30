# Partners

Admin › Objects › **Partners** (Pato, 2026-12-30, MESITA-8177: "rename commerces to partners"; `/partner-accounts`, `admin-commerces-list`) shows where each place stands with its prepayments: one row per place that has a [Partner account](../credit-lines/commerce-accounts.md), a Stripe account in the payments mode now set, or both (Pato, 2026-12-30, MESITA-8171: "they are Partners, Partner Accounts, and those have the life cycle"). It replaced two pages, Commerces and Stripes, whose addresses lead here. The page only reads: approving capacity, ending an account and opening another stay on Revisions › [Approvals](credit-lines-and-people.md).

Each row has:

- the place, whose name opens it in Mesita Business;
- the state of its newest account: Setting up, Selling, Paused, Payment due, In collection, Payment clearing or Settled. Beside it, why it is paused, or when it ended and who ended it. A place with a Stripe account and no Partner account reads "No Partner account";
- its Stripe state, how many things Stripe asks for now, and its country ([Stripe Connect](../stripe-connect/README.md#what-staff-read));
- what an ended account owes (once it is settled, the amount and the day it was paid are beside the state), the day the newest one opened, its earlier accounts, and its `acct_…`.

What each state means is in [Partner account](../diagrams/commerce-account.md). A place that is Setting up does not accept prepayments yet, so it is not a Mesita Partner yet.

## The order

The places that need someone come first:

1. paused, owing, or Restricted by Stripe;
2. something to fix in Stripe, or a new owner to confirm;
3. on their way, payment clearing, or paused by the owner's own switch;
4. selling;
5. settled, or marked not recovered.

## Where the state comes from

The server works it out (`_shared/admin/partner-state.ts`) and stores nothing. The console's words for it are in one file, `apps/web-admin/src/lib/partner-state.ts`; Approvals › Signals reads the same state and the same words. If any read fails, the page says it could not load, never a guessed state.

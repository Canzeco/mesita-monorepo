# Place

A **place** is everything Mesita knows and does with one restaurant. Its **profile** (photos, hours, menu) is only one part. The parts move on their own: a place can have a finished profile and no owner, or an owner and no Stripe account.

The place is the big box. Inside it sits a second box, its **Commerce account**: the Stripe connection, the signed terms, the balance limit and the credit guests hold. The place keeps one life; it may have several Commerce accounts over time, one open at a time ([Commerce account](commerce-account.md)).

## The whole life

**Diagram:** [place.mmd](place.mmd). How a place goes from a listing on Google to live, owned, signed, connected to Stripe and selling vouchers, how a new owner resumes its sales, and how it is disabled, closed and deleted. The inner box is its Commerce account, which can be terminated for good and ends apart from the place.

Selling needs each step before it; being seen needs only the build. Anyone can buy Premier for a live place, owned or not.

A place has one owner. A second person who proves they run it asks that owner, and has no access until they accept. An owner may transfer a place to another person, who must accept, and removes a place only once its Commerce account has ended and is settled, or if it never had one; until then it is Closing ([Joining, transferring, removing a place](../managers/joining-and-handing-over.md)).

## Every state, part by part

| Part | States |
| --- | --- |
| Status (`places.status`) | Building (`building`) · Live (`active`) · Disabled (`paused`) · Deleted (`archived`) |
| Google's word (`business_status`) | Operating · Closed for a while · Closed for good · Unknown |
| Profile | Building · Pulsing (Fast Update) · Rebuilding (Deep Update) · Built · Failed |
| Plan | Free · Premier |
| Owner | Unclaimed · Claim pending · Owned · Closing (its owner is taking it out) |
| Commerce account | None · Open · Terminated (built, and off until the contract text is published) |
| Stripe account, in the Commerce account | None · Onboarding · In review · Connected · Action needed · Payouts paused · Restricted · New owner |
| Commerce account's signature | Not signed · Signed · New owner |
| Guarantor, in the Commerce account | Not required (every place today) · Not asked · Waiting · Signed |
| Balance limit, in the Commerce account | Waiting (`pending`) · Approved · Live (`accepted_at`) · Ended |
| Reservations, Vouchers | On · Off, each the owner's switch. Setup ends with Small on and Big off (MESITA-7697) |
| Pay Bill | Always on once the limit is live; the owner has no switch |
| Mesita's locks | Vouchers locked · Pay Bill locked, over the owner's side |
| Closed (`closed_at`) | Open · Closed |

## How it closes

**Diagram:** [place-closing.mmd](place-closing.mmd). Google, guests or the owner say the place stopped; the signals are counted and shown to Mesita staff, who decide. It can be deleted only if it never signed a Commerce account.

- Neither Google nor a guest closes a place. Only a person at Mesita does.
- A place that ever signed a Commerce account is never deleted, even after its debt is paid: it stays closed and hidden. Closing refunds nobody.
- **Two endings, and an order.** Ending the Commerce account leaves the place on Mesita: profile, Premier, reservations and team stay. The owner removes the place only after that account ended and is settled (Commerce first, then Remove), or if it never had one. Ending an account is off today, so an owner with an open, signed account sees Closing and writes to support@mesita.ai.
- **Signals, never automatic.** Guests' reports (closed, or credits refused) and Google's word are counted per place; at the threshold (3 guests in 30 days, set in Admin) the place is first on Admin › Approvals › Signals, where staff dismiss the reports or stop its voucher sales. Nothing there ends an account. The owner can be asked once, behind a switch that is off ([Signals](../closure/signals.md)).
- Closing the place and ending its Commerce account are two things: a close can be undone and leaves the account open; an end cannot be undone and locks its guests' credit ([Commerce account](commerce-account.md)).

Docs: [Place states](../places/place-states.md) · [Creation](../creation/README.md) · [Verifications](../verifications/README.md) · [Stripe Connect](../stripe-connect/README.md) · [Balance limit](../credit-lines/README.md) · [Closure](../closure/README.md)

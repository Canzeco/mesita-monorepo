# Place

A **place** is everything Mesita knows and does with one restaurant. Its **profile** (photos, hours, menu) is only one part. The parts move on their own: a place can have a finished profile and no owner, or an owner and no Stripe account.

## The whole life

**Diagram:** [place.mmd](place.mmd). How a place goes from a listing on Google to live, owned, connected to Stripe and selling vouchers, how a new owner resumes its sales, and how it is disabled, closed, refunded and deleted.

Selling needs each step before it; being seen needs only the build. Anyone can buy Premier for a live place, owned or not.

## Every state, part by part

| Part | States |
| --- | --- |
| Status (`places.status`) | Building (`building`) · Live (`active`) · Disabled (`paused`) · Deleted (`archived`) |
| Google's word (`business_status`) | Operating · Closed for a while · Closed for good · Unknown |
| Profile | Building · Pulsing (Fast Update) · Rebuilding (Deep Update) · Built · Failed |
| Plan | Free · Premier |
| Owner | Unclaimed · Claim pending · Owned |
| Stripe account | None · Onboarding · In review · Connected · Action needed · Payouts paused · Restricted · New owner |
| Credit Account | Not signed · Signed · New owner |
| Credit line | Asked for (`pending`) · Approved · Live (`accepted`) · Ended |
| Reservations, Vouchers, Pay Bill | On · Off, each the owner's switch |
| Mesita's locks | Vouchers locked · Pay Bill locked, over the owner's switches |
| Closed (`closed_at`) | Open · Closed |
| Refund ticket | None · Waiting for the place · Refunding · Completed · Cancelled |

## How it closes

**Diagram:** [place-closing.mmd](place-closing.mmd). Google, a guest or the owner says the place closed, then Mesita staff check it, close it, and open a refund ticket when guests still hold credit.

- Neither Google nor a guest closes a place. Only a person at Mesita does.
- A place whose guests still hold credit cannot be deleted.

Docs: [Place states](../docs/atlas/place-states.md) · [Creation](../docs/creation/README.md) · [Verifications](../docs/verifications/README.md) · [Stripe Connect](../docs/stripe-connect/README.md) · [Credit lines](../docs/credit-lines/README.md) · [Closure](../docs/closure/README.md)

# Place

A **place** is everything Mesita knows and does with one restaurant. Its **profile** (photos, hours, menu) is only one part. The parts move on their own: a place can have a finished profile and no owner, or an owner and no Stripe account.

The place is the big box. Inside it sits a second box, its **Commerce account**: the Stripe connection, the Credit Account, the credit lines and the credit guests hold. The place keeps one life; it may have several Commerce accounts over time, one open at a time ([Commerce account](commerce-account.md)).

## The whole life

**Diagram:** [place.mmd](place.mmd). How a place goes from a listing on Google to live, owned, connected to Stripe and selling vouchers, how a new owner resumes its sales, and how it is disabled, closed and deleted. The inner box is its Commerce account.

Selling needs each step before it; being seen needs only the build. Anyone can buy Premier for a live place, owned or not.

## Every state, part by part

| Part | States |
| --- | --- |
| Status (`places.status`) | Building (`building`) · Live (`active`) · Disabled (`paused`) · Deleted (`archived`) |
| Google's word (`business_status`) | Operating · Closed for a while · Closed for good · Unknown |
| Profile | Building · Pulsing (Fast Update) · Rebuilding (Deep Update) · Built · Failed |
| Plan | Free · Premier |
| Owner | Unclaimed · Claim pending · Owned |
| Commerce account | None · Open · Terminated, the last designed and not built yet |
| Stripe account, in the Commerce account | None · Onboarding · In review · Connected · Action needed · Payouts paused · Restricted · New owner |
| Credit Account, in the Commerce account | Not signed · Signed · New owner |
| Credit line, in the Commerce account | Asked for (`pending`) · Approved · Live (`accepted`) · Ended |
| Reservations, Vouchers, Pay Bill | On · Off, each the owner's switch |
| Mesita's locks | Vouchers locked · Pay Bill locked, over the owner's switches |
| Closed (`closed_at`) | Open · Closed |

## How it closes

**Diagram:** [place-closing.mmd](place-closing.mmd). Google, a guest or the owner says the place closed, then Mesita staff check it and close it. It can be deleted only when no guest holds credit there.

- Neither Google nor a guest closes a place. Only a person at Mesita does.
- A place whose guests still hold credit, in any of its Commerce accounts, stays closed and cannot be deleted. Mesita refunds nobody.
- Closing the place and ending its Commerce account are two things: a close can be undone and leaves the account open.

Docs: [Place states](../docs/atlas/place-states.md) · [Creation](../docs/creation/README.md) · [Verifications](../docs/verifications/README.md) · [Stripe Connect](../docs/stripe-connect/README.md) · [Credit lines](../docs/credit-lines/README.md) · [Closure](../docs/closure/README.md)

# Place

A **place** is everything Mesita knows and does with one restaurant. Its **profile** (photos, hours, menu) is only one part. The parts move on their own: a place can have a finished profile and no owner, or an owner and no Stripe account.

## The whole life

```mermaid
flowchart TD
  G["On Google only"] -->|"Admin, a guest, an owner or a web visitor adds it"| B["Building: hidden"]
  B -->|"the first build ends, about 2 minutes"| L["Live: guests see it"]
  L -->|"someone proves they run it"| O["Owned"]
  O -->|"connects Stripe"| S["Can charge cards"]
  S -->|"signs the Credit Account"| C["Credit Account signed"]
  C -->|"asks for a credit line, Mesita approves, the owner accepts"| V["Sells vouchers"]
  L -.->|"Google says it closed, or a person hides it"| D["Disabled: hidden"]
  D -->|"a person enables it"| L
  L -.->|"Mesita closes it"| X["Closed: hidden, sells nothing"]
  D -.->|"Mesita closes it"| X
  X -->|"its guests still hold credit"| R["Refund ticket"]
  X -->|"it owes nothing"| A["Deleted: archived for good"]
  R -->|"every guest is paid"| A
  X -.->|"Mesita reopens it"| D
```

Selling needs each step before it; being seen needs only the build. Anyone can buy Premier for a live place, owned or not.

## Every state, part by part

| Part | States |
| --- | --- |
| Status (`places.status`) | Building (`building`) · Live (`active`) · Disabled (`paused`) · Deleted (`archived`) |
| Google's word (`business_status`) | Operating · Closed for a while · Closed for good · Unknown |
| Profile | Building · Pulsing (Fast Update) · Rebuilding (Deep Update) · Built · Failed |
| Plan | Free · Premier |
| Owner | Unclaimed · Claim pending · Owned |
| Stripe account | None · Onboarding · In review · Connected · Action needed · Payouts paused · Restricted |
| Credit Account | Not signed · Signed |
| Credit line | Asked for (`pending`) · Approved · Live (`accepted`) · Ended |
| Reservations, Vouchers, Pay Bill | On · Off, each the owner's switch |
| Mesita's locks | Vouchers locked · Pay Bill locked, over the owner's switches |
| Closed (`closed_at`) | Open · Closed |
| Refund ticket | None · Waiting for the place · Refunding · Completed · Cancelled |

## How it closes

```mermaid
flowchart TD
  GO["Google says closed"] -->|"the place is disabled at once"| Q["Places to check"]
  GU["A guest taps Report as closed"] -->|"nothing else changes"| Q
  OW["The owner tells Mesita"] --> ST
  Q --> ST{"Mesita staff check"}
  ST -->|"still open"| K["Still open: reports answered"]
  ST -->|"closed for good"| CL["Close place"]
  CL --> OWES{"Do guests hold credit?"}
  OWES -->|"yes"| RT["Open refund ticket"]
  OWES -->|"no"| DE["Delete, if wanted"]
  RT -->|"completed"| DE
```

- Neither Google nor a guest closes a place. Only a person at Mesita does.
- A place whose guests still hold credit cannot be deleted.

Docs: [Place states](../docs/atlas/place-states.md) · [Creation](../docs/creation/README.md) · [Verifications](../docs/verifications/README.md) · [Stripe Connect](../docs/stripe-connect/README.md) · [Credit lines](../docs/credit-lines/README.md) · [Closure](../docs/closure/README.md)

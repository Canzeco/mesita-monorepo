# Referral

A person with a Mesita consumer account shares a code. A place that pays with it gets 20% off, and the referrer earns half of what was paid.

## The whole path

```mermaid
flowchart TD
  A["A guest with a consumer account"] --> C["Makes a code on Me › Referrals"]
  A --> S["Connects Stripe, to receive money only"]
  C -->|"shares the code or its link"| P["Someone adds a place, or buys its first Premier"]
  P -->|"types the code: 20% off"| PAY["Pays Mesita by card"]
  PAY -->|"the purchase settles"| COM["Commission recorded: 50% of what was paid"]
  COM --> READY{"Is the referrer's Stripe ready?"}
  S --> READY
  READY -->|"yes"| T["Mesita transfers it, Stripe pays their bank"]
  READY -->|"not yet"| W["It waits"]
  W -->|"Stripe is ready"| T
```

## The commission

```mermaid
stateDiagram-v2
  [*] --> pending: the purchase settles
  pending --> transferred: the referrer's Stripe is ready
  pending --> void: the purchase is refunded first
  transferred --> reversed: a refund or dispute takes it back
  transferred --> owed_back: Stripe cannot take it back
  owed_back --> owed_back: the next commissions pay it off
  void --> [*]
  reversed --> [*]
```

## The referrer's Stripe account

```mermaid
stateDiagram-v2
  [*] --> none
  none --> onboarding: taps Connect
  onboarding --> ready: Stripe can pay them out
  ready --> onboarding: Stripe asks for more
```

## The numbers

| The place pays for | Price | With a code | The referrer earns |
| --- | --- | --- | --- |
| The add | US$20 | US$16 | US$8 |
| Premier, the add included | US$200 | US$160 | US$80 |

- **Mesita pays Stripe's fee**, out of its own half.
- A referrer can make a code and earn before connecting Stripe. The money waits until the account is ready.
- A code works on the add and on the place's first Premier only, never on a later year, a voucher or a bill.
- An owner may use their own code.

Docs: [Referrals](../docs/referrals/README.md) · [The commission](../docs/referrals/commission.md) · [Connecting Stripe](../docs/referrals/connecting-stripe.md)

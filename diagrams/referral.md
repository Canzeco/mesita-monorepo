# Referral

A person with a Mesita consumer account shares a code. A place that pays with it gets 20% off, and the referrer earns half of what was paid.

## The whole path

**Diagram:** [referral.mmd](referral.mmd). A guest shares a code, a place pays with 20% off, and the referrer earns 50% of what was paid once their Stripe account is ready.

## The commission

**Diagram:** [referral-commission.mmd](referral-commission.mmd). The referrer's money, from the purchase to the transfer, and what a refund or dispute takes back.

## The referrer's Stripe account

**Diagram:** [referral-stripe.mmd](referral-stripe.mmd). The referrer connects Stripe to receive money. The account is ready once Stripe can pay them out.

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

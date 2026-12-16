# Referral

A person with a Mesita consumer account shares a code. A place that pays with it gets 20% off, and the referrer earns half of what was paid.

## The whole path

**Diagram:** [referral.mmd](referral.mmd). A guest shares a code, a place pays with 20% off, the referrer earns 50% of what was paid, and Mesita's staff pay it to the referrer's bank account once bank payouts are open.

## The commission

**Diagram:** [referral-commission.mmd](referral-commission.mmd). The referrer's money, from the purchase to their bank account, and what a refund or a dispute takes back. Nothing moves by itself: staff press Pay in Admin › Payouts › Referrals.

| Stored word | What people read |
| --- | --- |
| `clearing` | Clearing |
| `needs_bank` | Needs bank account |
| `ready` | Ready to pay |
| `on_its_way` | On its way |
| `paid` | Paid |
| `on_hold` | On hold |
| `problem` | We're fixing it (Problem in Admin) |
| `void` | No commission |

- None of these words is stored on the commission: each is worked out from the row's facts and its payout.
- **While bank payouts are closed**, `needs_bank` and `ready` read as one line, Kept for you, and nothing can be paid.
- **A refund before the payout** makes the commission smaller. **After it**, the difference is owed back and comes off the referrer's next payout.
- **A dispute after the payout** counts as owed back while it is open, and stops counting if Mesita wins.

## The Referral ticket

**Diagram:** [referral-ticket.mmd](referral-ticket.mmd). What the referrer follows on their phone, one ticket for each purchase with their code: place paid, cleared, payout. It is the same commission above, read in three steps; nothing more is stored.

## The referrer's bank account

**Diagram:** [referral-bank-account.mmd](referral-bank-account.mmd). The referrer adds a bank account on Stripe's form to be paid. They can change it, never remove it. While bank payouts are closed there is no form.

## The numbers

| The place pays for | Price | With a code | The referrer earns |
| --- | --- | --- | --- |
| The add | US$20 | US$16 | US$8 |
| Premier, the add included | US$200 | US$160 | US$80 |

- **Mesita pays Stripe's fee**, out of its own half.
- A referrer can make a code and earn with no bank account. The money is kept until bank payouts are open and they add one.
- The code belongs to the person: changing the bank account never loses a commission. A code that ended stops earning; what it earned stays owed.
- A code works on the add and on the place's first Premier only, never on a later year, a voucher or a bill.
- An owner may use their own code.

Docs: [Referrals](../docs/referrals/README.md) · [The commission](../docs/referrals/commission.md) · [Taking a commission back](../docs/referrals/taking-a-commission-back.md) · [The bank account](../docs/referrals/bank-account.md) · [Payouts in Admin](../docs/admins/payouts.md)

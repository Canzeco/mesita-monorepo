# Referrals

**State: built, switched off.** It was live for a while. When it was taken out, nobody had made a code or earned anything. Pato runs it by hand for now.

## What it is

**Anyone who brings a restaurant to Mesita earns half of what it pays.** A guest makes a code and shares it. The restaurant that uses it pays 20% less. The guest earns 50% of what was really paid.

It was made with influencers in mind, but a waiter, a promoter or an agency joins the same way.

## The deal

| The place buys | Normal price | With a code | The referrer earns |
| --- | --- | --- | --- |
| Being added to Mesita | US$20 | US$16 | US$8 |
| A year of Premier | US$200 | US$160 | US$80 |

- It works when a place is **added**, and on its **first Premier purchase** only. Never on later years.
- Never on vouchers or Pay Bill. That money is the place's, not Mesita's.
- An owner may use their own code.
- Mesita keeps the other half, and pays the card fee from it.

## How it works

### The referrer

Opens Me › Referrals in the phone app, one page in four steps:

1. **How it works.** Three lines, and a table of what they earn.
2. **Setup.** They choose a code of 3 to 6 letters, and add a bank account.
3. **Redeemed.** One ticket for each purchase made with the code. Its bar reads Place paid, Cleared, Payout.
4. **Payouts.** What is on its way, what was paid.

They share the code with Copy or Share, which sends the link `mesita.ai/r/<CODE>`.

A code lasts 12 months. It renews by itself if it earned something.

### The place

Opens the link, sees the code and a button to add a place with it already typed. Or types the code when paying. The price changes at once.

### Mesita

- **Admin › People › Referrals** lists every referrer, their codes, and what each earned.
- **Staff send each payment by hand** from Admin › Payouts. Nothing sends money by itself.
- **A refund cancels the earning. A dispute holds it.** If it was already paid, the next payout is smaller.

The website also had a Referrals page for influencers, with the steps and the amounts.

## What exists today

Everything above, hidden by two switches:

| Switch | Where | What it closes |
| --- | --- | --- |
| The flag `genesis_partners`, off | `app_config.feature_flags`, by migration `20270205120000_partners_off.sql` | The server: every partner function answers 404 `not_available`, and no checkout takes a code |
| `REFERRALS_OPEN`, false | `lib/referrals-open.ts` in the phone app and in `apps/web-landing` | The screens: no card on Me, no menu item, and the links go on to Add a place |

In the code it is called **partner**: the tables `partners`, `partner_codes`, `partner_commissions` and `place_partner_codes`, and the functions `consumer-partner-*`, `business-partner-code-check` and `admin-partner*`. People read Referrals, because "partners" sounds like co-owners in Mexico.

The mechanics, one topic a page, are in [Referrals](../docs/referrals/README.md). The drawing is [Diagrams › Referral](../diagrams/referral.md).

## What is missing

- **Stripe's approval to pay people's banks.** The flag `global_payouts` waits for it. Without it a referrer earns and cannot be paid.
- **One full test of a payout.** Mesita holds dollars and the person receives pesos. What rate and fee Stripe takes is not known until one test runs from end to end.
- **Two numbers Pato sets:** the smallest payout, and extra days to wait for disputes. Both are empty.
- **The tax answer.** How a payment to a person is declared in Mexico is a question for the accountant.

## Why it waits

It is out of the MVP (Pato, 2026-12-17, MESITA-7215). Mesita cannot pay the people who earn, and a program that promises money it cannot send loses the very people it needs. Nobody was using it. The first referrers can be looked after in person.

## Running it by hand meanwhile

Pato agrees it with the person directly. With the flag off the checkouts take no code, so a 20% discount or a payment happens outside the product, and no record of it exists in Mesita. **Suggestion:** keep a simple private list of who brought which place and what was agreed, so those people can be moved in when it opens.

## When to bring it back

When Stripe approves bank payouts, and more people bring places than one person can follow by hand.

## Steps to bring it back

1. Stripe approves, and one payout runs from end to end in test mode.
2. Pato sets the smallest payout and the extra wait, or leaves them empty on purpose.
3. A migration turns `genesis_partners` on, and another `global_payouts`.
4. `REFERRALS_OPEN` becomes true in both files. The website changes on merge; the phone needs a new build.
5. Make a code, add a place with it, and follow the money to a real bank account.
6. Invite the people who were looked after by hand.

Turning it on without payouts is possible too. The app then says "Kept for you" and promises no date. It is not recommended, for the reason above.

## Open questions

- How are payments to people taxed and invoiced in Mexico? For the accountant.
- Does "no refunds" at the checkout hold under Mexican consumer law? For the lawyer. It matters because a refund cancels an earning.
- If Premier becomes a yearly subscription (`premier_subscriptions`), codes work only when adding a place. Does the first Premier keep its 50%?
- Do people brought by hand get a code, and their past places counted?

## Where the detail lives

[Referrals](../docs/referrals/README.md) · [The commission](../docs/referrals/commission.md) · [Open questions](../docs/referrals/open-questions.md) · [Paying people in their bank](../docs/disputes-and-refunds/paying-people.md).

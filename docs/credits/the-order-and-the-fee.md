# The order and the fee

A place sells credit only after three steps, in a fixed order, and every sale then runs on the place's own Stripe account, with Mesita's fee taken at the charge. This file says what the order is, where the server enforces it, and who pays what on each charge.

## The order a place follows

1. **Connect Stripe.** The place opens a Stripe Connect account (Express dashboard) and becomes the merchant of record: every guest charge is a direct charge on its account, the money lands there, and Stripe collects the place's details and bears card losses. [Stripe Connect](../stripe-connect/README.md).
2. **Sign the Credit Account.** The owner signs, in the app, the agreement that says the credit guests buy is the place's debt to them and stays owed and honoured. The signature is tied to a terms version; new terms need a new signature. [Credit lines › Sign the Credit Account](../credit-lines/sign-the-credit-account.md).
3. **Get an approved credit line.** The owner requests a line of a fixed size and answers a short questionnaire; Mesita staff approve or reject it by hand. The sum of live lines is the place's limit. [Credit lines › Request a credit line](../credit-lines/request-a-credit-line.md).

Then the owner switches the vouchers on ([Offers](../offers/README.md)).

**The server enforces the order on every door**, so no screen can skip it:

- A credit line request is refused until Stripe charges (`stripe_not_charging`) and the Credit Account is signed at the current version (`needs_contract`).
- A voucher switch cannot be turned on without a current signature (409 `needs_contract`) and a charging Stripe account (409 `needs_stripe`) (`business-payment-set`).
- With switches on but no live line, the vouchers stay paused with reason `no_line`, and the guest reads "No offers" (`vouchersOnSale` in `_shared/wallet/vouchers.ts`, `roomPause` in `_shared/wallet/credit-room.ts`).
- At the buy door the place's room is checked again inside one database call (`wallet_open_purchase`, under the place's advisory lock): a basket that would pass the limit is refused 409 `place_cap`.

Business › Commerce draws these steps as an onboarding checklist until the place has held an approved line; [Business app › Onboarding: Commerce](../business-app/onboarding-payments.md).

## Who pays what

The place is the merchant of record. Mesita's fee is taken at the charge, and Mesita pays Stripe's card fee (Pato, 2026-12-13, MESITA-6768):

| Sale | Mesita's fee | How it is collected |
| --- | --- | --- |
| A voucher (Buy Credits) | 5% of the price, never of the bonus | At the charge, as Stripe's application fee |
| A bill paid by card through Mesita | 5% of the card part, never of the tip | At the charge, as Stripe's application fee |
| A bill paid with credit or at the table | None | Nothing to collect |
| An accepted bid | 10% of what the guest paid, never of the bonus | At the charge, as Stripe's application fee |

The rates are three constants in `_shared/wallet/money.ts`, never knobs: `MESITA_FEE_BPS_VOUCHER` (500), `MESITA_FEE_BPS_BILL` (500) and `MESITA_FEE_BPS_BID` (1000). Every sale stores its own fee when it opens (`application_fee_cents`), so a later change never moves a row already opened, and the charge carries that stored number. Nothing bills a fee later.

One switch turns collection on: `money_config.collect_fee`. It is off until a live-mode test shows Stripe takes Mesita's application fee on a Mexican account (Stripe refused it on 2026-11-08); off, the place keeps the whole charge. Mesita paying Stripe's card fee needs accounts created with `fees.payer = application`, which waits for the fee-payer probe. The full model and worked examples are [Pricing › Mesita's fee](../pricing/mesitas-fee.md). What a place sees of it, payment by payment, is [The fee breakdown](fee-breakdown.md).

## What the money never does

- Mesita never receives or holds a guest's money for a voucher, a bill or a bid beyond its own fee; the rest lands on the place's Stripe account at the sale.
- Mesita's fee is never billed to the place afterwards: Stripe splits it off the guest's charge (5% on vouchers and card bills, 10% on accepted bids). [Premier](../premier/README.md), the paid visibility plan, is separate and changes no fee.
- There is no cashback and no discount on a bill. The guest's benefit is the voucher's bonus credit.

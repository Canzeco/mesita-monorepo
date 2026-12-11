# The order and the fee

A place sells credit only after three steps, in a fixed order, and every sale then runs on the place's own Stripe account with no Mesita fee except on bids. This file says what the order is, where the server enforces it, and who pays what on each charge.

## The order a place follows

1. **Connect Stripe.** The place opens a Stripe Connect account (Express dashboard) and becomes the merchant of record: every guest charge is a direct charge on its account, the money lands there, and Stripe collects the place's details and bears card losses. [Stripe Connect](../stripe-connect/README.md).
2. **Sign the Credit Account.** The owner signs, in the app, the agreement that says the credit guests buy is the place's debt to them and stays owed and honoured. The signature is tied to a terms version; new terms need a new signature. [Credit lines › Sign the Credit Account](../credit-lines/sign-the-credit-account.md).
3. **Get an approved credit line.** The owner requests a line of a fixed size and answers a short questionnaire; Mesita staff approve or reject it by hand. The sum of live lines is the place's limit. [Credit lines › Request a credit line](../credit-lines/request-a-credit-line.md).

Then the owner switches the vouchers on ([Offers](../offers/README.md)).

**The server enforces the order on every door**, so no screen can skip it:

- A credit line request is refused until Stripe charges and the Credit Account is signed at the current version (`needs_contract`).
- A voucher switch cannot be turned on without a current signature (409 `needs_contract`) and a charging Stripe account (409 `needs_stripe`) (`business-payment-set`).
- With switches on but no live line, the vouchers stay paused with reason `no_line`, and the guest reads "No offers" (`vouchersOnSale` in `_shared/wallet/vouchers.ts`, `roomPause` in `_shared/wallet/credit-room.ts`).
- At the buy door the place's room is checked again inside one database call (`wallet_open_purchase`, under the place's advisory lock): a basket that would pass the limit is refused 409 `place_cap`.

Business › Payments draws these steps as an onboarding checklist until the place has held an approved line; [Business app › Onboarding: Payments](../business-app/onboarding-payments.md).

## Who pays what

The place is the merchant of record and pays Stripe's processing fee on every charge. Mesita's fee is:

| Sale | Mesita's fee | How it is collected |
| --- | --- | --- |
| A voucher (Buy Credits) | 0% | Nothing to collect |
| A bill paid through Mesita | 0% | Nothing to collect |
| An accepted bid | 10% of what the guest paid, never of the bonus | Owed, and charged to the place's card once a month on Mesita's own Stripe account |

The rates are two constants in `_shared/wallet/money.ts`, never knobs: `MESITA_FEE_BPS_VOUCHER` (0) and `MESITA_FEE_BPS_BID` (1000). Every purchase stores its own fee when it opens (`application_fee_cents`, on the price only), so a later change never moves a row already opened. `fee.ts` is the one module that decides whether a charge carries Mesita's fee; the switch `money_config.collect_fee` is off, so no voucher charge carries a Stripe application fee. Mesita's platform is a US Stripe account, which Stripe refuses an application fee on a Mexican connected account; that is why a bid's 10% is billed monthly instead of taken at the charge.

The full fee model, the monthly bid charge (behind the `bid_fee_charge` flag) and the worked examples are [Pricing › Mesita's fee](../pricing/mesitas-fee.md). What a place sees of it, payment by payment, is [The fee breakdown](fee-breakdown.md).

## What the money never does

- Mesita never receives or holds a guest's money for a voucher or a bill; it lands on the place's Stripe account at the sale.
- Mesita takes nothing on vouchers or bills. The only fee on a sale is the monthly 10% on accepted bids. [Premier](../premier/README.md), the paid visibility plan, is separate and changes no fee.
- There is no cashback and no discount on a bill. The guest's benefit is the voucher's bonus credit.

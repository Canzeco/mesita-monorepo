# The order and the fee

A place sells credit only after two steps, in a fixed order, and every sale then runs on the place's own Stripe account, with Mesita's fee taken at the charge. This file says what the order is, where the server enforces it, and who pays what on each charge.

## The order a place follows

1. **Sign the Merchant agreement.** The owner signs, in the app, the agreement that says the credit guests buy is the place's debt to them and stays owed and honoured. It is tied to a terms version; a new version is signed again. It names no amount. [Balance limit › Sign the Merchant agreement](../credit-lines/sign-the-commerce-account.md).
2. **Connect Stripe.** The place opens a Stripe Connect account (Express dashboard) and becomes the merchant of record: every guest charge is a direct charge on its account, the money lands there, and Stripe collects the place's details and bears card losses. [Stripe Connect](../stripe-connect/README.md).
3. **Get the limits.** The owner requests a balance limit, US$1,000 or US$10,000, before or after Stripe ([Request a balance limit](../credit-lines/request-a-credit-line.md)), and Mesita approves it inside the same step. The limit is live once it is approved and Stripe takes payments. [Approvals](../credit-lines/staff-decision.md).

Then the owner switches the vouchers on ([Offers](../offers/README.md)).

**The server enforces the order on every door**, so no screen can skip it:

- The terms are accepted before Stripe (MESITA-7260) and before a request (`needs_contract`). A balance limit goes live only with a current acceptance and a Stripe account that charges.
- A voucher switch cannot be turned on without a current signature (409 `needs_contract`) and a charging Stripe account (409 `needs_stripe`) (`business-payment-set`).
- With switches on but no live limit, the vouchers stay paused with reason `no_line`, and the guest reads "Not available" on Buy Credits (`vouchersOnSale` in `_shared/wallet/vouchers.ts`, `roomPause` in `_shared/wallet/credit-room.ts`).
- At the buy door the place's room is checked again inside one database call (`wallet_open_purchase`, under the place's advisory lock): a basket that would pass the limit is refused 409 `place_cap`.
- **One guest's limit** (Pato, 2026-12-17, MESITA-7247). A guest holds at most the credit of **10 Big vouchers** at one place, bonus included: MX$22,000, US$1,100, at today's price and bonus (`guest_credit_limit`). It counts everything they hold there: ready and pending credit, gifts they sent that nobody took, and purchases still being paid (`guest_credit_room`). A purchase or a bid that would pass it opens nothing (409 `guest_cap`, with `held_cents` and `limit_cents`), and a gift that would pass it cannot be claimed and stays open ([Sending credit › Take](../gifts/sending-credit.md#take)). Both are checked under the place's advisory lock, so a purchase and a claim at once cannot both pass. Spending credit makes room again. Credit that comes back to its owner is never refused: a gift taken back was already counted, and a refunded bill returns what they had.

Business › Payments draws these steps as an onboarding checklist until the place has held a live line; [Business app › Onboarding: Payments](../business-app/onboarding-payments.md).

## Who pays what

The place is the merchant of record. Mesita's fee is taken at the charge, and Mesita pays Stripe's card fee (Pato, 2026-12-13, MESITA-6768):

| Sale | Mesita's fee | How it is collected |
| --- | --- | --- |
| A voucher (Buy Credits) | 5% of the price, never of the bonus | At the charge, as Stripe's application fee |
| A bill paid by card through Mesita | 5% of the card part, never of the tip | At the charge, as Stripe's application fee |
| A bill paid with credit or at the table | None | Nothing to collect |
| An accepted bid | 5% of what the guest paid, never of the bonus | At the charge, as Stripe's application fee |

The rates are three constants in `_shared/wallet/money.ts`, never knobs: `MESITA_FEE_BPS_VOUCHER` (500), `MESITA_FEE_BPS_BILL` (500) and `MESITA_FEE_BPS_BID` (500). Every sale stores its own fee when it opens (`application_fee_cents`), so a later change never moves a row already opened, and the charge carries that stored number. Nothing bills a fee later.

One switch turns collection on: `money_config.collect_fee`. It is off until a live-mode test shows Stripe takes Mesita's application fee on a Mexican account (Stripe refused it on 2026-11-08); off, the place keeps the whole charge. Mesita paying Stripe's card fee needs accounts created with `fees.payer = application`, which waits for the fee-payer probe. The full model and worked examples are [Pricing › Mesita's fee](../pricing/mesitas-fee.md). What a place sees of it, payment by payment, is [The fee breakdown](fee-breakdown.md).

## What the money never does

- Mesita never receives or holds a guest's money for a voucher, a bill or a bid beyond its own fee; the rest lands on the place's Stripe account at the sale.
- Mesita's fee is never billed to the place afterwards: Stripe splits it off the guest's charge (5% on vouchers, card bills and accepted bids). [Premier](../premier/README.md), the paid visibility plan, is separate and changes no fee.
- There is no cashback and no discount on a bill. The guest's benefit is the voucher's bonus credit.

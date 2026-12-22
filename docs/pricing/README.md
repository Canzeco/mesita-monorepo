# Pricing

What Mesita charges, and where each price lives. There are two kinds of money Mesita earns. **Mesita's fee** is a cut of guest sales at a place: 5% of what the guest pays, on a voucher, a bill paid by card through Mesita and an accepted bid. It is a constant in code, never a setting, and it is taken at the guest's charge as Stripe's application fee, the same in every country; Mesita pays Stripe's card fee. **Platform prices** are what someone pays Mesita directly: adding a place Mesita does not list yet (US$20, one time) and Premier, the one paid plan (US$200 for a year, one-time Checkout, never renewing; there is no Premier Pro or Premier Max, and Max's price is only stored for places that still hold Max days). They are set by hand in Admin › Pricing, one US-dollar price each, in `platform_prices`: `place_create_cents` (2000) and `premier_pro_cents` (20000, the key keeps its name). The seed and fallback is `PLATFORM_PRICE_SEED` in `_shared/pricing/platform-prices.ts`. Adding a place with Premier is US$200: the add is included in Premier's price. A referral code takes 20% off either, and its referrer earns 50% of what was charged ([Referrals](../referrals/README.md)).

Each platform price is also a Stripe Price on Mesita's own account, made by the server when Admin › Pricing saves it. The add-a-place Checkout charges the stored add Price; Premier's one-time Checkout charges an inline line at the saved amount. The public page `mesita.ai/pricing` lists the plans and their rules; it is anonymous, so it holds a twin of the prices that a test keeps equal to the server's.

On the phone app the same two prices will be sold through Apple's and Google's own sheet as two consumable store products, `place_add` (US$20) and `premier_year` (US$200), at the same US-dollar prices, Mesita absorbing the store's commission. It is built dark behind the `store_purchases` flag, which is off; the store products and keys are Pato's ([Store rules](../mobile-app/store-rules.md#store-billing-built-dark)). mesita.ai and Mesita Business on the web stay on Stripe, and vouchers, Pay Bill, gifts and bids stay on Stripe everywhere.

One more amount is not a price: when a place pays the debt of an ended Commerce account by card, Stripe's fee is added on top, so Mesita gets the whole debt and earns nothing ([Pay the debt](../credit-lines/pay-the-debt.md#what-the-place-pays)).

## Topics

- [Mesita's fee](mesitas-fee.md)
- [Plans and prices](plans-and-prices-page.md)
- [The Stripe catalog and its test harness](stripe-catalog.md)
- [For the accountant](for-the-accountant.md)
- [For the accountant: termination](for-the-accountant-termination.md)

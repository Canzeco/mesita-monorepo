# Pricing

What Mesita charges, and where each price lives. There are two kinds of money Mesita earns. **Mesita's fee** is a cut of guest sales at a place: 5% on vouchers and on bills paid by card through Mesita, 10% of the price on an accepted bid. It is a constant in code, never a setting, and it is taken at the guest's charge as Stripe's application fee, the same in every country; Mesita pays Stripe's card fee. **Platform prices** are what someone pays Mesita directly: adding a place Mesita does not list yet (US$10, one time, MESITA-6759; US$1 before) and Premier, the one paid plan (US$120 for a year, one-time Checkout, never renewing, MESITA-6696; Premier Pro and Premier Max are gone, and Max's price is only stored for places that still hold Max days). They are set by hand in Admin › Payments, one US-dollar price each, in `platform_prices`: `place_create_cents` (1000) and `premier_pro_cents` (12000, the key keeps its old name). The seed and fallback is `PLATFORM_PRICE_SEED` in `_shared/pricing/platform-prices.ts`. Adding a place with Premier is the two together, US$130.

Each platform price is also a Stripe Price on Mesita's own account, made by the server when Admin › Payments saves it. The add-a-place Checkout charges the stored add Price; Premier's one-time Checkout charges an inline line at the saved amount. The public page `mesita.ai/pricing` lists the plans and their rules; it is anonymous, so it holds a twin of the prices and fees that a test keeps equal to the server's.

## Topics

- [Mesita's fee](mesitas-fee.md)
- [Plans and prices](plans-and-prices-page.md)
- [The Stripe catalog and its test harness](stripe-catalog.md)
- [For the accountant](for-the-accountant.md)

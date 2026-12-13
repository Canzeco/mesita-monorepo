# Pricing

What Mesita charges, and where each price lives. There are two kinds of money Mesita earns. **Mesita's fee** is a cut of guest sales at a place: 5% on vouchers and on bills paid by card through Mesita, 10% of the price on an accepted bid. It is a constant in code, never a setting, and it is taken at the guest's charge as Stripe's application fee, the same in every country; Mesita pays Stripe's card fee. **Platform prices** are what someone pays Mesita directly: adding a place Mesita does not list yet (US$1, one time, MESITA-6697) and Premier (US$120 a year, one time, never renewing, MESITA-6696; Max is stored but no longer sold). They are set by hand in Admin › Pricing, one US-dollar price each.

Each platform price is also a Stripe Price on Mesita's own account, made by the server when Admin › Pricing saves it, and the add-a-place and Premier checkouts charge those Prices. The public page `mesita.ai/pricing` lists the plans and their rules; it is anonymous, so it holds a twin of the prices and fees that a test keeps equal to the server's.

## Topics

- [Mesita's fee](mesitas-fee.md)
- [Plans and prices](plans-and-prices-page.md)
- [The Stripe catalog and its test harness](stripe-catalog.md)
- [For the accountant](for-the-accountant.md)

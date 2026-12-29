# Vouchers

**Every voucher purchase has one structure, wherever it is bought.** It is one record that says who paid, where it came from, who owns it and its state (`wallet_purchases`: `paid_by`, `channel` and `source`, `consumer_id`, `status` and `claimed_at`). Bought in the app, the buyer owns it at once. Bought with [Quick Checkout](quick-checkout.md), the owner stays empty until someone takes it. There is no shared account for the ones nobody took yet.

Vouchers are how a guest buys credit at a place in advance: **Buy Credits**. A guest pays a fixed price and gets that price as credit at once, plus a bonus that lands three hours later. Every place sells the same three vouchers, **Small** (MX$200, +5%), **Medium** (MX$500, +10%) and **Big** (MX$2,000, +20%); a place only switches each one on or off ([Offers](../offers/README.md)). Prepaying is the only way a guest earns a bonus: no bill earns credit back, because what Mesita sells is prepayments to places (Pato, 2026-12-27). The guest's money is charged on the place's own Stripe account; the credit is the place's debt and is spent at the table through the waiter ([Credits](../credits/README.md), [Pay bill](../pay-bill/README.md)).

A purchase runs like this: the guest picks a voucher on the place's Offers page in the phone app, pays with a saved card or Apple Pay / Google Pay, and `consumer-voucher-buy` checks every gate, opens one row per voucher unit under the place's credit room, and charges one PaymentIntent. When Stripe says it succeeded, the paid part is credited Available at once and the bonus Pending for three hours. The guest is told twice: when the credit arrives and when the bonus is ready. The purchase is a **voucher ticket** with its own statuses.

Key words: **price** (what the guest pays), **bonus** (the percent on top, paid by the place in food), **face value** or **credit** (price plus bonus), **basket** (several vouchers in one charge), **the package** (the one row of prices and bonuses for every place, `cashback_defaults`). Prices and bonuses are Mesita's configuration on Admin › Pricing, never the owner's. Mesita's fee is 5% of the price, never of the bonus, taken at the charge as Stripe's application fee ([Mesita's fee](../pricing/mesitas-fee.md)).

## Topics

- [Catalog and prices](catalog-and-prices.md)
- [Buy Credits: how a purchase runs](buy-credits.md)
- [Buy Credits on the web](buy-on-the-web.md)
- [Quick Checkout](quick-checkout.md): a visitor with no account pays on Stripe's page and takes the credit through a link (built, off)
- [The voucher ticket](ticket.md)
- [Special vouchers](special.md): credit sold out of a Mesita Capital purchase, and the three kinds of voucher (built, off)
- [The payee of an advance](special-payee.md): who was paid, the place's own Stripe account, and who reads the amounts
- [Special vouchers for guests](special-for-guests.md): the gold card on Buy Credits, "N left", and buying one

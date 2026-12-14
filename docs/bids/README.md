# Bids

Bid Credits lets a guest name the money and let places compete for it. The guest offers MX$200, MX$500 or MX$1,000 in cash (US$20, US$50, US$100, US$200 or US$500 at places in dollars) for a place's credit and sends the offer to two to ten places they pick. The offer carries a bonus that starts at 50% and falls two points a minute to 20% in 15 minutes, then stays at 20% until the bid ends, 1 hour after it was sent. Any of the picked places can accept by hand. The first place to accept, whose charge on the guest's saved card succeeds, wins: the guest's card is charged on that place's own Stripe account, the price is spendable credit at once and the bonus lands 1 hour later. Every other place reads "Taken by another place". Nothing is charged when the bid is sent, and a bid that nobody accepts simply expires.

The words to know: a **bid** is one offer (`wallet_bids`), sent to its **places** (`wallet_bid_places`); it is **live** until a place's Accept puts it in **accepting** (the charge is running), then **accepted** (paid), or it ends **expired**, **cancelled** (the guest took it back) or **failed** (the card was declined). A bid is in its places' **currency**, one per bid: pesos or dollars; bids are off in any other ([The offer](overview.md#the-offer)). A won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds, disputes, closure refunds) applies to it. Mesita's 10% of the price is taken at the charge: the place receives 90% and Mesita pays the card fee ([Mesita's 10% fee on bids](mesitas-fee.md)).

Bids sit behind the `bids` feature flag, which is on in production; Admin › Flags turns it off. With it off every bid door answers 404 `not_available` except `consumer-bid-cancel`, so a guest can always take a live bid back. Bids were off for launch on 2026-12-13 (MESITA-6839: Coming soon screens, no Business Bids) and went back on the same day (MESITA-6875, Pato: bids are core for the MVP); the Coming soon screens were deleted.

The whole lifecycle on one page, from Send to its end, is [The bid lifecycle](lifecycle.md).

## Topics

- [The bid lifecycle](lifecycle.md)
- [How a bid works](overview.md)
- [Accepting a bid and the charge](accepting.md)
- [The bid pushes](team-pushes.md)
- [Mesita's 10% fee on bids](mesitas-fee.md)
- [Bid Credits on the phone](mobile-app.md)
- [Bids on the Business side](business-app.md)
- [The bid ticket](ticket.md)

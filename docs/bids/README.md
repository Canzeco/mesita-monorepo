# Bids

Bid Credits lets a guest name the money and let places compete for it. The guest offers MX$200, MX$500 or MX$1,000 in cash (US$20, US$50, US$100, US$200 or US$500 at places in dollars) for a place's credit and sends the offer to two to twenty places they pick. The offer carries a bonus that starts at 50% and falls in a straight line, 1 point every 2 minutes, reaching 20% as the bid ends, 1 hour after it was sent. Any of the picked places can accept by hand. The first place to accept, whose charge on the guest's saved card succeeds, wins: the guest's card is charged on that place's own Stripe account, the price is spendable credit at once and the bonus lands 1 hour later. Every other place reads "Taken by another place". Nothing is charged when the bid is sent, and a bid that nobody accepts simply expires.

The words to know: a **bid** is one offer (`wallet_bids`), sent to its **places** (`wallet_bid_places`); it is **live** until a place's Accept puts it in **accepting** (the charge is running), then **accepted** (paid), or it ends **expired**, **cancelled** (the guest took it back) or **failed** (the card was declined). A bid is in its places' **currency**, one per bid: pesos or dollars; bids are off in any other ([The offer](overview.md#the-offer)). A won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds made in Stripe, disputes) applies to it. Mesita's 10% of the price is taken at the charge once fee collection is on (it is off today): the place then receives 90% and Mesita pays the card fee ([Mesita's 10% fee on bids](mesitas-fee.md)).

Bids sit behind the `bids` feature flag, which only a migration turns on or off ([Feature flags](../operations/feature-flags.md)). With it off every bid door answers 404 `not_available` except `consumer-bid-cancel`, so a guest can always take a live bid back.

**Bids are not live at launch.** The flag is off, so Business shows no Bids (no menu row; a place opens on Activity) and no team push goes out. A guest still sees Bid Credits in one place, the phone's Pay tab: a blue tile marked **Soon**. No place profile shows it, on the phone or the web (Pato, 2026-12-15). A tap opens How it works (`/pay/bid-soon`, `bid-soon-screen.tsx`), a pushed page, never the bid flow. Its numbers (the amounts, 50% to 20% over the hour, 1 point every 2 minutes) are written into the copy (`bids.soon.*`), since the server's rules answer 404 while bids are off. mesita.ai/business-portal names no Bids (it is the Business App listing, with no pricing); the guest landing says Bid Credits is coming soon. The client switch is `BIDS_SOON` in `apps/mobile/shared/src/lib/bids-soon.ts`. The page ends in **Tell me when it's ready**, which counts who wants bids. Why they wait, the count and the steps to open them are [Why bids are off, and how to open them](launching-bids.md).

The whole lifecycle on one page, from Send to its end, is [The bid lifecycle](lifecycle.md).

## Topics

- [Why bids are off, and how to open them](launching-bids.md)
- [The bid lifecycle](lifecycle.md)
- [How a bid works](overview.md)
- [Accepting a bid and the charge](accepting.md)
- [The bid pushes](team-pushes.md)
- [Mesita's 10% fee on bids](mesitas-fee.md)
- [Bid Credits on the phone](mobile-app.md)
- [Bids on the Business side](business-app.md)
- [The bid ticket](ticket.md)

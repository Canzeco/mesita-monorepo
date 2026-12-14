# Bids

Bid Credits lets a guest name the money and let places compete for it. The guest offers MX$200, MX$500 or MX$1,000 in cash (US$20, US$50, US$100, US$200 or US$500 at places in dollars) for a place's credit and sends the offer to two to ten places they pick. The offer carries a bonus that starts at 50% and falls in a straight line, 1 point every 2 minutes, reaching 20% as the bid ends, 1 hour after it was sent (MESITA-6953). Any of the picked places can accept by hand. The first place to accept, whose charge on the guest's saved card succeeds, wins: the guest's card is charged on that place's own Stripe account, the price is spendable credit at once and the bonus lands 1 hour later. Every other place reads "Taken by another place". Nothing is charged when the bid is sent, and a bid that nobody accepts simply expires.

The words to know: a **bid** is one offer (`wallet_bids`), sent to its **places** (`wallet_bid_places`); it is **live** until a place's Accept puts it in **accepting** (the charge is running), then **accepted** (paid), or it ends **expired**, **cancelled** (the guest took it back) or **failed** (the card was declined). A bid is in its places' **currency**, one per bid: pesos or dollars; bids are off in any other ([The offer](overview.md#the-offer)). A won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds, disputes, closure refunds) applies to it. Mesita's 10% of the price is taken at the charge: the place receives 90% and Mesita pays the card fee ([Mesita's 10% fee on bids](mesitas-fee.md)).

Bids sit behind the `bids` feature flag; Admin › Flags turns it on and off. With it off every bid door answers 404 `not_available` except `consumer-bid-cancel`, so a guest can always take a live bid back.

**Bids are not live at launch** (MESITA-6839, Pato 2026-12-13; on again for a few hours under MESITA-6875, off again under MESITA-6887). The flag is off, so Business shows no Bids (no menu row; a place opens on Activity) and no team push goes out. The guest still sees Bid Credits, marked **Coming soon**: the Pay tab's blue tile and the place screen's Bid Credits button on the phone, and the place's Bid Credits button on the guest web (mesita.ai), drawn at every place whatever the place read says. A tap opens How it works, never the bid flow; its first paragraph explains Bids as a Dutch auction, *subasta holandesa* (the price starts high and drops until someone says yes; here the bonus drops), Pato's pick of ten drafts (MESITA-6981): on the phone its own pushed page, like Buy Credits (`/place/<id>/bid-soon` from a place, `/pay/bid-soon` from Pay, both `bid-soon-screen.tsx`; a modal sheet until MESITA-6959), and `BidSoonDialog.tsx` on the web, opened by `openBidsSoon()` (MESITA-6887). Its numbers (the amounts, 50% to 20% over the hour, 1 point every 2 minutes) are written into the copy (`bids.soon.*` on the phone, `guest.bidsSoon.*` on the web), since the server's rules answer 404 while bids are off. mesita.ai/business names no Bids (it is the Business App listing since MESITA-6889, with no pricing); the guest landing says Bid Credits is coming soon. The client switch is `BIDS_SOON` in `apps/mobile/src/lib/bids-soon.ts` and the package's `PlaceActions.bidsSoon` on the web. To turn Bids on: the flag on, `BIDS_SOON` false, the web's `bidsSoon` and `openBidsSoon` dropped, and the landing words put back.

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

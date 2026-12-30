# Bids

Bid Credits lets a guest name the money and let places compete for it. A bid comes in two sizes, each with a fixed bonus that never moves: a **Small Bid** is MX$200 at +30% (MX$260 of credit) and a **Big Bid** is MX$2,000 at +40% (MX$2,800 of credit); at places in dollars they are US$10 and US$100, the Small and Big voucher prices. The guest sends one bid to two to twenty places they pick, and the places have 10 minutes. Each place answers **Not now** or **Accept**. The first place to accept, whose charge on the guest's saved card succeeds, wins: the card is charged on that place's own Stripe account, the price is spendable credit at once and the bonus lands 3 hours later. Every other place reads "Taken by another place". Nothing is charged when the bid is sent, and a bid that nobody accepts simply expires.

The words to know: a **bid** is one offer (`wallet_bids`), sent to its **places** (`wallet_bid_places`, each with its own **answer**: none yet, `not_now`, `card_declined` or `accepted`); it is **live** until a place's Accept puts it in **accepting** (the charge is running), then **accepted** (paid), or it ends **expired**, **cancelled** (the guest took it back) or **failed** (the card was declined at every place that tried, [When the card is refused](accepting.md#when-the-card-is-refused)). A bid is in its places' **currency**, one per bid: pesos or dollars; bids are off in any other ([The offer](overview.md#the-offer)). A won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds made in Stripe, disputes) applies to it. A bid is one of the three kinds of voucher, Standard · Special · Bid (`voucherKindOf`, [Special vouchers](../vouchers/special.md#three-kinds-of-voucher)): it shares the balance limit's room with Standard vouchers and takes none of Mesita Capital. Mesita's 5% of the price is taken at the charge once fee collection is on (it is off today): the place then receives 95% and Mesita pays the card fee ([Mesita's fee on bids](mesitas-fee.md)).

Bids sit behind the `bids` feature flag, which only a migration turns on or off ([Feature flags](../operations/feature-flags.md)). With it off every bid door answers 404 `not_available` except `consumer-bid-cancel`, so a guest can always take a live bid back.

**Bids are live** (Pato, 2026-12-21: "return bids system", "yes, both for the mvp"; the flag went on in MESITA-7601), and fixed since MESITA-7662 (Pato, 2026-12-22). Business shows Bids on the web, the owner gets its push in the Mesita app while the Business phone app is paused (MESITA-8132), and on the phone Bid is a choice of a place's Buy Credits, after the vouchers, where the place takes a bid now (MESITA-7775); a tap opens Send a bid (`/pay/bid`). The guest landing (mesita.ai, `/investors` and its thesis) describes Bid Credits as live, its numbers from the `bid_config` twin. Mesita staff read every bid on Admin › Activity › Bids ([Admin › Bids](../admins/bids.md)). What is on, what must hold and how to close them: [Bids are live, and how to close them](launching-bids.md).

The whole lifecycle on one page, from Send to its end, is [The bid lifecycle](lifecycle.md).

## Topics

- [Bids are live, and how to close them](launching-bids.md)
- [The bid lifecycle](lifecycle.md)
- [How a bid works](overview.md)
- [Accepting a bid and the charge](accepting.md)
- [An Accept that never finishes](accept-timeout.md)
- [When a bid goes wrong](unhappy-paths.md)
- [The bid pushes](team-pushes.md)
- [Mesita's fee on bids](mesitas-fee.md)
- [Bid Credits on the phone](mobile-app.md)
- [Bids on the Business side](business-app.md)
- [The bid ticket](ticket.md)

## Hidden by Capabilities

Bid Credits needs the `bids` flag and Admin › Capabilities › Payments ([Capabilities](../admins/capabilities.md), MESITA-7700). Payments off: no Bid choice or Bid Bonus percent anywhere, no Activity › Bids in the Business app, and `consumer-bid-send` answers 404 `not_available`. A bid already sent keeps its ticket and can still be cancelled, accepted or run out.

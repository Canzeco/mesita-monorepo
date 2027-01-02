# Bids

> **Not in the MVP** (Pato, 2027-01-02, MESITA-8235). Bid Credits is built and switched off: nobody can send or accept a bid, and no screen offers one. Nothing was deleted. **To bring it back:** a migration sets `feature_flags.bids` to true, `bids` goes to true for Mesita in `apps/mobile/shared/src/lib/app-features.ts`, and the rest of the steps are in [Future › Bid Credits](../future/bids.md#steps-to-bring-it-back). The pages here are how it works when it is on.

Bid Credits lets a guest name the money and let places compete for it. A bid comes in two sizes, each with a fixed bonus that never moves: a **Small Bid** is MX$200 at +30% (MX$260 of credit) and a **Big Bid** is MX$2,000 at +40% (MX$2,800 of credit); at places in dollars they are US$10 and US$100, the Small and Big voucher prices. The guest sends one bid to two to twenty places they pick, and the places have 10 minutes. Each place answers **Not now** or **Accept**. The first place to accept, whose charge on the guest's saved card succeeds, wins: the card is charged on that place's own Stripe account, the price is spendable credit at once and the bonus lands 3 hours later. Every other place reads "Taken by another place". Nothing is charged when the bid is sent, and a bid that nobody accepts simply expires.

The words to know: a **bid** is one offer (`wallet_bids`), sent to its **places** (`wallet_bid_places`, each with its own **answer**: none yet, `not_now`, `card_declined` or `accepted`); it is **live** until a place's Accept puts it in **accepting** (the charge is running), then **accepted** (paid), or it ends **expired**, **cancelled** (the guest took it back) or **failed** (the card was declined at every place that tried, [When the card is refused](accepting.md#when-the-card-is-refused)). A bid is in its places' **currency**, one per bid: pesos or dollars; bids are off in any other ([The offer](overview.md#the-offer)). A won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds made in Stripe, disputes) applies to it. A bid is one of the three kinds of voucher, Standard · Special · Bid (`voucherKindOf`, [Special vouchers](../vouchers/special.md#three-kinds-of-voucher)): it shares the balance limit's room with Standard vouchers and takes none of Mesita Capital. Mesita's 5% of the price is taken at the charge once fee collection is on (it is off today): the place then receives 95% and Mesita pays the card fee ([Mesita's fee on bids](mesitas-fee.md)).

Bids sit behind the `bids` feature flag, which only a migration turns on or off ([Feature flags](../operations/feature-flags.md)). With it off the doors that send, accept, decline or change a bid answer 404 `not_available`. `consumer-bid-cancel` is never gated, so a guest can always take a live bid back, and the two lists still answer past bids to whoever has any. What stays on and why: [Switched off, and how to bring them back](launching-bids.md). Mesita staff read every bid on Admin › Activity › Bids ([Admin › Bids](../admins/bids.md)).

The whole lifecycle on one page, from Send to its end, is [The bid lifecycle](lifecycle.md).

## Topics

- [Switched off, and how to bring them back](launching-bids.md)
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

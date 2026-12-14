# Not built, and gone

What the money side does not have, so nobody assumes it exists, and what it had and removed, one dated line each, so nobody rebuilds it. The MX$10,000 voucher gets its own section because it may come back.

## Not built

- **DocuSign for the Credit Account.** The in-app signature is the signature; DocuSign waits on the lawyer's text and an account.
- **The monthly fee charge** (MESITA-6648, MESITA-6725): gone 2026-12-13 (MESITA-6768). Every fee is taken at the charge instead; `money_config.collect_fee` turns that on and stays off until a live test shows Stripe takes Mesita's application fee on a Mexican account ([The order and the fee](the-order-and-the-fee.md)).
- **An admin editor for the Credit Account text.** A new version is one reviewed insert into `credit_account_terms`.
- **An admin section for the texts of the credit line decision email.**
- **Auto-approval of a credit line.** Staff decide each request by hand.
- **A per-place fee.** The fee is the same at every place: 5% on vouchers and card bills, 10% on bids.
- **Gift expiry.** An open gift link stays open until a friend takes it or the sender takes it back.

## Gone

- **Cashback on a bill**: gone 2026-12-04. `loyalty_cards` is refused as a switch and the SQL guard refuses turning it on.
- **Card bill pay with a fee**: gone 2026-12-04; card bill pay returned; its 5% of the card part is taken at the charge (MESITA-6768), off at every place until its owner turns `pay_cards` on ([Pay bill](../pay-bill/README.md)).
- **The Welcome voucher** and its requirements: off sale 2026-12-06 (MESITA-6212). Its key stays only so old purchases read ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)).
- **The Medium voucher** (MX$1,000 +20%): off sale 2026-12-11 (MESITA-6667). Big does its job.
- **The 95% split** (the place nets 95% of every purchase): replaced 2026-12-10 by 0% on vouchers and bills, 10% on bids (MESITA-6645).
- **Discount**: gone 2026-11-27.
- **VIP and split bills**: dropped from the schema 2026-12-02. **The Story reward**: gone.
- **The fee invoice through Stripe Billing**: off 2026-12-01.
- **The Credits Limit tiers** and Admin › Credits Limit: replaced by credit lines.
- **A code, a name or an account per waiter**: gone 2026-12-02. The scan of the guest's QR is the waiter's key ([Pay bill](../pay-bill/README.md)).
- **A per-place switch to skip "Is this your guest?"**: gone 2026-12-04. Every checkout asks.
- **The US$100,000 credit line size**: closed to new requests 2026-12-08.
- **A Stripe Mexico platform** of Mesita's Mexican company: cancelled 2026-12-08. It reopens only if Pato reverses the US-platform model.

## Out of the MVP, may come back: the MX$10,000 +50% voucher

Big used to cost MX$10,000 and pay +50% (MX$15,000 of credit), and Mesita called it financing: cash for the place today, repaid in food. Pato removed it from the MVP on 2026-12-11 (MESITA-6667) and asked that the reasons stay written down. Buy Credits became Small MX$200 +10% and Big MX$2,000 +20%. Why it left:

- It can hurt Mesita badly and cannot help it much. Mesita earns 0% on vouchers, and a place that sells a few MX$10,000 vouchers, spends the cash and closes leaves guests holding credit they cannot use, bought through Mesita.
- The owners keenest on MX$10,000 up front are the ones short of cash, so it puts guests' money where it is least safe.
- It mostly discounts a place's regulars, who already pay full price.
- A MX$10,000 purchase is a way to pull cash from a card, and a dispute on it is ten times a MX$1,000 one.
- An instant +50% breaks the ladder: waiting on a bid is meant to earn at least as much as buying at once, and the bid floor is 20%.
- It is money now, repaid later, with no legal review yet ([For the lawyer](for-the-lawyer.md)).

**It may return** as a deliberate financing product for places with a track record, after the lawyer has looked. Bringing it back is one decision plus configuration: a price and a bonus on Admin › Payments (the package row still allows a bonus up to +50%), on Big's key or a new one. No sale of it ever happened, so nothing has to be migrated.

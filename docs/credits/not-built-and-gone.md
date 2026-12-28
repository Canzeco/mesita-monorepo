# Not built, and gone

What the money side does not have, so nobody assumes it exists, and what it had and removed, one dated line each, so nobody rebuilds it. The MX$10,000 voucher gets its own section because it may come back.

## Not built

- **Docusign for the Merchant account.** The in-app signature is the signature; Docusign waits on the lawyer's text and a developer account ([the planned order](../credit-lines/sign-the-commerce-account.md#the-full-contract-comes-later-not-built)).
- **A monthly fee charge.** None exists. Every fee is taken at the charge instead; `money_config.collect_fee` turns that on and stays off until a live test shows Stripe takes Mesita's application fee on a Mexican account ([The order and the fee](the-order-and-the-fee.md)).
- **An admin editor for the Merchant account terms.** A new version is one reviewed insert into `credit_account_terms`.
- **An admin section for the texts of the balance limit decision email.**
- **Lowering a place's balance limit.** A limit only grows; the brake is switching its selling off ([It only grows](../credit-lines/README.md#it-only-grows)).
- **A per-place fee.** The fee is the same at every place and on every sale: 5% on vouchers, card bills and bids.
- **The three vouchers on the guest and Business screens** (Small MX$200 +5%, Medium MX$500 +10%, Big MX$2,000 +20%): the server sells all three (MESITA-8092); the screens still draw Small and Big, until MESITA-8093 ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)).
- **Gift expiry.** An open gift link stays open until a friend takes it or the sender takes it back.

## Gone

- **Cashback on a bill**: gone 2026-12-04, and for good on 2026-12-27 (Pato: "there are no cashbacks anymore"). A bonus is earned only by prepaying. `loyalty_cards` is refused as a switch and the SQL guard refuses turning it on; Business shows no cashback line on a bill and no cashback column in its export (MESITA-8088). The stored names stay (`cashback_cents`, `cashback_bps`, `cashback_defaults`).
- **Card bill pay with a fee**: gone 2026-12-04; card bill pay returned; its 5% of the card part is taken at the charge, off at every place until its owner turns `pay_cards` on ([Pay bill](../pay-bill/README.md)).
- **The Welcome voucher** and its requirements: deleted for good 2026-12-19 (MESITA-7490, Pato: "forever"). Small, Medium and Big are the only three ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)).
- **The Medium voucher at MX$1,000**: off sale 2026-12-11 (MESITA-6667). Medium sells again at MX$500 +10% (MESITA-8092).
- **The 95% split** (the place nets 95% of every purchase): replaced by Mesita's fee, 5% on vouchers, card bills and bids, taken at the charge ([Mesita's fee](../pricing/mesitas-fee.md)).
- **Discount**: gone 2026-11-27.
- **VIP and split bills**: dropped from the schema 2026-12-02. **The Story reward**: gone.
- **The fee invoice through Stripe Billing**: off 2026-12-01.
- **The Credits Limit tiers** and Admin › Credits Limit: replaced by the [balance limit](../credit-lines/README.md).
- **A code, a name or an account per waiter**: gone 2026-12-02. The scan of the guest's QR is the waiter's key ([Pay bill](../pay-bill/README.md)).
- **"Is this your guest?"**, the waiter's photo check, and its per-place switch: gone. The page shows the guest's first name and opens on the keypad.
- **A Stripe Mexico platform** of Mesita's Mexican company: cancelled 2026-12-08. It reopens only if Pato reverses the US-platform model.

## Out of the MVP, may come back: the MX$10,000 +50% voucher

Big at MX$10,000 paid +50% (MX$15,000 of credit), and Mesita called it financing: cash for the place today, repaid in food. Pato removed it from the MVP on 2026-12-11 (MESITA-6667) and asked that the reasons stay written down. Buy Credits became Small MX$200 +10% and Big MX$2,000 +20% (+5% and +10% from 2026-12-26, MESITA-8046; Small +5%, Medium MX$500 +10% and Big +20% since MESITA-8092). Why it left:

- It can hurt Mesita badly and cannot help it much. Mesita earns only its 5% on a voucher, and a place that sells a few MX$10,000 vouchers, spends the cash and closes leaves guests holding credit they cannot use, bought through Mesita.
- The owners keenest on MX$10,000 up front are the ones short of cash, so it puts guests' money where it is least safe.
- It mostly discounts a place's regulars, who already pay full price.
- A MX$10,000 purchase is a way to pull cash from a card, and a dispute on it is ten times a MX$1,000 one.
- An instant +50% breaks the ladder: waiting on a bid is meant to earn more than buying at once, and a bid's bonus is +30% (Small) or +40% (Big).
- It is money now, repaid later, with no legal review yet ([For the lawyer](for-the-lawyer.md)).

**It may return** as a deliberate financing product for places with a track record, after the lawyer has looked. Bringing it back is one decision plus configuration: a price and a bonus on Admin › Pricing (the package row still allows a bonus up to +50%), on Big's key or a new one. No sale of it ever happened, so nothing has to be migrated.

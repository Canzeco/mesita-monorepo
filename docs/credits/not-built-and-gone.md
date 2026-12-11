# Not built, and gone

## Not built

- DocuSign for the Credit Account: the in-app signature is the signature (§2); DocuSign waits on the lawyer's text and an account.
- Fee collection at the charge: `money_config.collect_fee` is off and waits on the route Pato picks (§7).
- An admin editor for the Credit Account text: a new version is one reviewed insert (§2).
- An admin config section for the credit line decision email's texts (§3).
- A push to the guest when a bid's charge fails (§13).
- A list of Google-disabled places in Admin: a filter is the list (§9b).
- Auto-approve of a credit line: staff decide each request by hand (§3).
- A per-place fee: the fee is the same at every place, 0% on vouchers and 10% on bids (§7).
- The 95% split (MESITA-6458, 2026-12-09): replaced on 2026-12-10 by the model in §7.

## Gone

One line each, so nobody rebuilds them.

- Cashback on a bill: gone 2026-12-04. Card bill pay, gone the same day, came back on 2026-12-11 with no Mesita fee, off at every place until its owner turns `pay_cards` on (§10).
- The Welcome voucher and its requirements: gone 2026-12-06 (§5 says what is left of the key).
- The MX$10,000 +50% Big voucher: out of the MVP 2026-12-11 (MESITA-6667). It may come back; the section below says why it left and how it returns.
- The Medium voucher (MX$1,000 +20%): off sale 2026-12-11; Big, now MX$2,000 +20%, does its job (§5 says what is left of the key).
- Discount: gone 2026-11-27.
- VIP and split bills: dropped from the schema 2026-12-02.
- The Story reward: gone.
- The fee invoice through Stripe Billing: off 2026-12-01. A place is never billed by Mesita.
- The Credits Limit tiers and Admin › Credits Limit: replaced by credit lines (§3).
- A code, a name or an account per waiter: gone 2026-12-02. The scan of the guest's QR is the waiter's key (§10b).
- The owner's button that signs every waiter out: gone 2026-12-08. Staff bump the place's scan epoch (§10b).
- A per-place switch to skip "Is this your guest?": gone 2026-12-04. Every checkout asks.
- The US$100,000 credit line size: closed to new requests 2026-12-08 (§3).
- A Stripe Mexico platform of Mesita's Mexican company: canceled 2026-12-08; it reopens only if Pato reverses the US-platform model (§7).

## Out of the MVP, may come back: the MX$10,000 +50% voucher

Until 2026-12-11 Big cost MX$10,000 and paid +50% (MX$15,000 of credit), and Mesita called it financing: cash for the place today, repaid in food. Pato removed it that day ("Remove big but keep in documentation why you removed that voucher for the MVP"), and Buy Credits became Small MX$200 +10% and Big MX$2,000 +20% (§5). Why it left:

- It can hurt Mesita badly and cannot help it much. Mesita earns 0% on vouchers, and a place that sells a few MX$10,000 vouchers, spends the cash and closes leaves guests holding credit they cannot use, bought through Mesita.
- The owners keenest on MX$10,000 up front are the ones short of cash, so it puts guests' money where it is least safe.
- It mostly discounts a place's regulars, who already pay full price.
- A MX$10,000 purchase is a way to pull cash from a card, and a dispute on it is ten times a MX$1,000 one.
- An instant +50% breaks the ladder: waiting on a bid is meant to earn more than buying at once, and the bid floor is 20% (§13).
- It is money now repaid later, with no legal review yet (For the lawyer).

**It may return** as a deliberate financing product: for places with a track record, after the lawyer has looked. Bringing it back is one decision plus configuration: a price and a bonus on Admin › Pricing (the package row still allows up to +50%), on Big's key or a new one. No sale of it ever happened, so nothing has to be migrated.

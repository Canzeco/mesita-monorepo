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
- The screens of Pay Bill by card (§10): the phone's "Pay MX$X with Visa ·· 4242" and its decline line, the waiter's tender line, the `pay_cards` switch on Business › Payments (web and phone together) and the Bill row with its Stripe fee. The backend is built and dormant.

## Gone

One line each, so nobody rebuilds them.

- Cashback on a bill: gone 2026-12-04. Card bill pay, gone the same day, came back on 2026-12-11 with no Mesita fee and dormant behind `pay_cards` (§10).
- The Welcome voucher and its requirements: gone 2026-12-06 (§5 says what is left of the key).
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

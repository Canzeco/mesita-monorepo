-- MESITA-7260 (Pato, 2026-12-17) — The agreement is signed before Stripe.
--
-- The owner accepts the terms first and connects Stripe after, so the text
-- says when the US$10,000 line opens and at which day's rate: the day it
-- opens, not the day of the signature. It also opens in plain words, drops
-- cashback (gone) and says a full contract follows (MESITA-7261).
--
-- One new row: the older texts stay stored as signed (the table is frozen).
-- Production holds no signature today (read 2026-12-17), so nobody is asked
-- to sign again. requires_guarantor stays false.

insert into public.credit_account_terms (version, text, sha256, created_by)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex'), 'MESITA-7260'
  from (values
    ('package-2026-12-3', $terms$Mesita credits agreement (version package-2026-12-3).

In plain words. Mesita lets your guests pay your place today for food they eat later. The money goes to your place's own Stripe account. In return your place owes your guests that credit, plus a bonus, and repays it in food at your normal menu prices. This is a first, short agreement. Mesita will later ask you to sign a full contract; until you do, this one holds.

1. Offers. Mesita sets one package of offers for every place on Mesita, and no voucher bonus goes above +50%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.

2. Your guests' credit is your debt. Credit guests buy here is owed by your place, not by Mesita. You honour it for in-person visits here, at its full value and at your normal menu prices, and it never expires. You pay the bonus in food: guests spend their credit here.

3. Your credit line. This account comes with one credit line of US$10,000 for this place. Each branch has its own account and its own line. The line is the most prepaid credit, the bonus included, that your guests may hold here at once. It opens once you have signed and your Stripe account takes payments. It is converted to your place's currency at the European Central Bank (ECB) rate of the day it opens, and that local amount never changes. When your guests hold that much, new sales pause until they spend some of it. Mesita may add a line, or end one with a note saying why; credit already sold stays owed and honoured.

4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice.

5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.

6. Currency. Your credits run in your place's currency, fixed when you sign.

7. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

comment on function public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text) is
  'MESITA-7239: the US$10,000 credit line that comes with the signed Credit Account. Opens once it is signed and Stripe charges (MESITA-7260). One per Commerce account and mode, for ever; asked again it answers the line on record. Called by business-loyalty-cards-contract-sign and business-payments-get.';

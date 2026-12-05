-- MESITA-5637 — The credit line terms say what the system does: redeemed
-- credit frees the OLDEST line first (MESITA-5590 made the ledger do so and
-- records it per entry in wallet_entry_lines).
--
-- credit-2026-12, clause 4, says "frees your newest line first". A signed
-- text is never edited: that row stays as signed, byte for byte, and lines
-- signed at it keep pointing at it. This adds the next version,
-- credit-2026-12-2. It differs from credit-2026-12 in two places only: the
-- version in the title, and clause 4, which now says oldest first and that
-- the order covers every line the place holds, earlier ones included.
-- CREDIT_TERMS_VERSION (_shared/business/credit-lines.ts) moves to it in the
-- same PR, so every request sent from then on shows and signs this text.
--
-- Additive and idempotent: one insert, on conflict do nothing. No line, no
-- signature and no limit is touched.

do $$
begin
  if (select sha256 from public.credit_terms where version = 'credit-2026-12')
       is distinct from '2941f6ee3d65bcf964f104a2301856c3c950cb7e45ed8a0b7ebdff2156a6bc5a' then
    raise exception 'MESITA-5637: credit-2026-12 is not the text places signed; refusing to add a version beside it';
  end if;
end $$;

insert into public.credit_terms (version, text, sha256)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex')
  from (values
    ('credit-2026-12-2', $terms$Mesita credit line terms (version credit-2026-12-2)

1. What a credit line is. A credit line is the most prepaid credit (the price guests pay for vouchers plus the bonus Mesita shows them) that your place may owe its guests at once through Mesita. The line is stated in US dollars and converted to your place's currency at the European Central Bank (ECB) rate shown when you sign. That local amount is fixed for the life of the line. Later exchange rates never change it. More credit means a new line at the rate of that day.

2. Signing. Sending a credit line request signs these terms for your place. Mesita may approve or reject it. If Mesita approves it, the line counts toward your limit at once. Until then you may withdraw it.

3. Your guests' credit is your obligation. Every credit a guest buys at your place is owed by your place. You honour it for in-person visits at your place, at its full value, and it never expires. Ending or lowering a line never cancels credit already sold.

4. How lines fill. Your lines fill oldest first. Credit your guests redeem frees your oldest line first. This order applies to every line your place holds, including lines signed under earlier terms. When the credit your guests hold reaches the total of your lines, new sales pause until guests redeem or a new line is approved.

5. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice. A fee outside it needs a new line.

6. Payments, refunds and disputes. Guests pay through your connected Stripe account. Refunds and card disputes are carried by that account.

7. Ending a line. Mesita may end a line, with a note saying why. It stops counting toward your limit at once. Credit already sold stays owed and honoured.

8. These terms add to Mesita's terms for businesses. Where they differ about credit lines, these terms win.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

comment on table public.credit_terms is
  'MESITA-5409: the credit line terms by version. A line''s terms_version/text_sha256 point here; a new text is a new version (a migration), old lines keep theirs. sha256 is checked against text. Current: credit-2026-12-2 (MESITA-5637, clause 4: redeemed credit frees the oldest line first); credit-2026-12 stays as signed. RLS on, no policy: Edge Functions only.';

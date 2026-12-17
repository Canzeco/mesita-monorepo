-- MESITA-7239 (Pato, 2026-12-17) — The Credit Account comes with US$10,000 of
-- credit. The owner signs one agreement and the place can sell credit at once:
-- no size to pick, no questionnaire, no approval. Each place (each branch) has
-- its own Commerce account, so each has its own US$10,000.
--
--   1. credit_account_terms   package-2026-12-2, the new current text
--   2. credit_terms           included-2026-12, the terms an included line names
--   3. place_credit_line_include, the one writer of an included line
--
-- Production holds no signature and no line today (read 2026-12-17), so nobody
-- is asked to sign again.

-- ━━━ 1. The agreement ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The old text stays stored as signed (the table is frozen). The line's own
-- terms (credit-2026-12-2) are folded in here, because this is now the only
-- text an owner signs. requires_guarantor stays false: the guarantor waits for
-- the lawyer's text (MESITA-3274).

insert into public.credit_account_terms (version, text, sha256, created_by)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex'), 'MESITA-7239'
  from (values
    ('package-2026-12-2', $terms$Mesita credits agreement (version package-2026-12-2).

1. Offers. Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.

2. Your guests' credit is your debt. Credit guests buy here is owed by your place. You honour it for in-person visits here, at its full value, and it never expires. You pay the bonus in food: guests spend their credit here.

3. Your credit line. This account comes with one credit line of US$10,000 for this place. Each branch has its own account and its own line. The line is the most prepaid credit, the bonus included, that your guests may hold here at once. It is converted to your place's currency at the European Central Bank (ECB) rate of the day you sign, and that local amount never changes. When your guests hold that much, new sales pause until they spend some of it. Mesita may add a line, or end one with a note saying why; credit already sold stays owed and honoured.

4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice.

5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.

6. Currency. Your credits run in your place's currency, fixed when you sign.

7. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

-- ━━━ 2. The terms an included line names ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.credit_terms (version, text, sha256)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex')
  from (values
    ('included-2026-12', 'The credit line that comes with the Mesita credits agreement. Its terms are the ones of the agreement signed with it (version package-2026-12-2 or later), clauses 2 to 7.')
  ) as v(version, text)
on conflict (version) do nothing;

-- ━━━ 3. The line ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- One per Commerce account and mode, for ever: an ended one is not replaced.

create unique index if not exists place_credit_lines_one_included
  on public.place_credit_lines (commerce_account_id, livemode)
  where terms_version like 'included-%';

create or replace function public.place_credit_line_include(p_place_id uuid, p_livemode boolean, p_fx_rate numeric, p_fx_date date, p_fx_source text, p_by uuid, p_by_email text, p_ip text, p_user_agent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  -- US$10,000, whatever the caller thinks (Pato, 2026-12-17).
  c_usd_cents constant bigint := 1000000;
  v_account uuid := internal.commerce_account_open_id(p_place_id);
  v_currency text;
  v_id uuid;
begin
  if v_account is null then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  -- Two signatures at once: the second waits here and finds the line.
  perform 1 from public.commerce_accounts where id = v_account for update;
  select id into v_id from public.place_credit_lines
   where commerce_account_id = v_account and livemode = p_livemode and terms_version like 'included-%';
  if v_id is not null then
    return jsonb_build_object('ok', true, 'replay', true, 'line_id', v_id);
  end if;
  -- The signature that brings the line: the owner's, at the current text.
  if not exists (select 1 from internal.commerce_account_contract(v_account)) then
    return jsonb_build_object('ok', false, 'code', 'needs_contract');
  end if;
  if not internal.commerce_guarantor_ok(v_account) then
    return jsonb_build_object('ok', false, 'code', 'needs_guarantor');
  end if;
  if not exists (select 1 from public.place_payment_accounts a
                  where a.place_id = p_place_id and a.charges_enabled and a.livemode = p_livemode) then
    return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
  end if;
  if p_fx_rate is null or p_fx_rate <= 0 or p_fx_date is null or p_by is null
     or p_fx_source is null or p_fx_source not in ('ecb', 'identity') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  -- A rate of 1 is for dollars only, and dollars take no other.
  if v_currency is null or (v_currency = 'usd') <> (p_fx_source = 'identity') then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch');
  end if;
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email, signed_at,
                                         decided_at, decision_note, decision_seen_at,
                                         accepted_at, accepted_by, accepted_by_email, accepted_ip, accepted_user_agent)
  values (p_place_id, p_livemode, gen_random_uuid(), c_usd_cents, v_currency, p_fx_rate, p_fx_date,
          p_fx_source, round(c_usd_cents * p_fx_rate)::bigint, 500, 500, 500,
          'included-2026-12', (select sha256 from public.credit_terms where version = 'included-2026-12'),
          'approved', p_by, p_by_email, now(),
          -- Nobody decided it, so there is no decision to tell the owner about.
          now(), 'Comes with the Credit Account', now(),
          now(), p_by, p_by_email, left(p_ip, 100), left(p_user_agent, 400))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'replay', false, 'line_id', v_id,
                            'limit_after_cents', public.place_credit_limit(p_place_id, p_livemode));
end;
$function$;
revoke all on function public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text) to service_role;
comment on function public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text) is
  'MESITA-7239: the US$10,000 credit line that comes with the signed Credit Account, live at once. One per Commerce account and mode, for ever; asked again it answers the line on record. Called by business-loyalty-cards-contract-sign only.';

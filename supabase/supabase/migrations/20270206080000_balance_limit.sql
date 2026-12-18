-- MESITA-7407 (Pato, 2026-12-18) — The balance limit.
--
-- The Commerce account no longer brings US$10,000. An owner does four things,
-- in this order except that 2 and 3 may swap: accepts the terms, connects
-- Stripe, requests a balance limit (US$1,000 or US$10,000, one click), and
-- Mesita approves it. The limit goes live when it is approved AND Stripe
-- takes payments, whichever comes last, with no second click by the owner.
--
-- The limit only grows while the Commerce account is open: a request names the
-- new total and its row holds the increase alone (raises_from_usd_cents), so
-- the sum of the live rows is the total and the part already live keeps the
-- rate it got. Nobody ends a limit by hand any more; termination does.
--
-- Stored names keep the old words (place_credit_lines, credit_terms). Read
-- 2026-12-18: production holds no line and no signature, so nothing moves.

-- ── 1. The request ─────────────────────────────────────────────────────────

alter table public.place_credit_lines
  add column raises_from_usd_cents bigint not null default 0,
  add column request_ip text check (request_ip is null or length(request_ip) <= 100),
  add column request_user_agent text check (request_user_agent is null or length(request_user_agent) <= 400),
  add constraint place_credit_lines_raises_chk
    check (raises_from_usd_cents >= 0 and (raises_from_usd_cents = 0 or (usd_cents is not null and raises_from_usd_cents < usd_cents)));

comment on column public.place_credit_lines.raises_from_usd_cents is
  'MESITA-7407: the balance limit this request starts from, in US cents (0 = the first). usd_cents is the new total; local_cents is the increase alone.';
comment on column public.place_credit_lines.request_ip is
  'MESITA-7407: where the owner sent the request from. Sending it accepts the terms, so it is the legal record; copied to accepted_ip when the limit goes live.';
comment on column public.place_credit_lines.request_user_agent is
  'MESITA-7407: the browser the owner sent the request from; copied to accepted_user_agent when the limit goes live.';

-- ── 2. The two texts ───────────────────────────────────────────────────────

insert into public.credit_account_terms (version, text, sha256, created_by)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex'), 'MESITA-7407'
  from (values
    ('package-2026-12-4', $terms$Mesita credits agreement (version package-2026-12-4).

In plain words. Mesita lets your guests pay your place today for food they eat later. The money goes to your place's own Stripe account. In return your place owes your guests that prepaid balance, plus a bonus, and repays it in food at your normal menu prices. This is a first, short agreement. Mesita will later ask you to sign a full contract; until you do, this one holds.

1. Offers. Mesita sets one package of offers for every place on Mesita, and no voucher bonus goes above +50%. A change applies to vouchers bought after it, never to balance guests already hold. You turn each offer on or off.

2. Your guests' prepaid balance is your debt. Balance guests buy here is owed by your place, not by Mesita. You honour it for in-person visits here, at its full value and at your normal menu prices, and it never expires. You pay the bonus in food: guests spend their balance here.

3. Your balance limit. The balance limit is the most prepaid balance, the bonus included, that your guests may hold here at once. This agreement does not set it: you request one, and Mesita approves or rejects it. You sell nothing in advance until a balance limit is live. Each branch has its own account and its own limit. While this account is open the limit can grow and never goes down. When your guests hold that much, new sales pause until they spend some of it.

4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your balance limit request. Mesita may change the fee inside that range with 30 days' notice.

5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.

6. Currency. Your guests' balance runs in your place's currency, fixed when you sign.

7. Ending. You can turn offers off at any time. Balance already sold stays owed and honoured.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

insert into public.credit_terms (version, text, sha256)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex')
  from (values
    ('balance-2026-12', $terms$Mesita balance limit terms (version balance-2026-12)

1. What it is. The balance limit is the most prepaid balance (the price guests pay for vouchers plus the bonus Mesita shows them) that your guests may hold at your place at once. It is not a loan: Mesita lends your place nothing.

2. Requesting. Sending a request accepts these terms for your place. Mesita may approve or reject it. Until then you may withdraw it.

3. Going live. An approved balance limit goes live as soon as your Stripe account takes payments, or at once when it already does. The limit is stated in US dollars and converted to your place's currency at the European Central Bank (ECB) rate of the day it goes live. That local amount is then fixed: later exchange rates never change it.

4. Growing. You may request a higher limit. The amount you request is the new total. Only the increase is converted, at the rate of the day it goes live. If Mesita rejects a higher limit, the one you have stays. The limit never goes down while your Commerce account is open. To sell less, turn your selling switches off.

5. The balance is your obligation. Every balance a guest buys at your place is owed by your place. You honour it for in-person visits at your place, at its full value, and it never expires.

6. Reaching the limit. When your guests hold the whole limit, new sales pause. They open again as guests spend, or when a higher limit goes live.

7. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your request. Mesita may change the fee inside that range with 30 days' notice.

8. Payments, refunds and disputes. Guests pay through your connected Stripe account. Refunds and card disputes are carried by that account.

9. Ending. The limit ends when your Commerce account is terminated. Balance already sold stays owed until it is spent or refunded.

10. These terms add to Mesita's terms for businesses. Where they differ about the balance limit, these terms win.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

-- ── 3. The decision: approve before Stripe, never end ──────────────────────

create or replace function public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_limit bigint;
begin
  -- MESITA-7407: a limit only grows, so there is no 'end'.
  if p_action is null or p_action not in ('approve', 'reject') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_line.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
  end if;
  if p_action = 'reject' and v_note is null then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_action = 'approve' then
    -- MESITA-7123: a line of a terminated Commerce account is history.
    if v_line.commerce_account_id is distinct from internal.commerce_account_open_id(v_line.place_id) then
      return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
    end if;
    select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
    if v_place_currency is distinct from v_line.currency then
      return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                'line_currency', v_line.currency, 'place_currency', v_place_currency);
    end if;
    -- MESITA-7125: the text asks for a guarantor and none has signed it.
    if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then
      return jsonb_build_object('ok', false, 'code', 'needs_guarantor');
    end if;
  end if;
  update public.place_credit_lines
     set status = case p_action when 'approve' then 'approved' else 'rejected' end,
         decided_by = p_admin, decided_at = now(), decision_note = v_note
   where id = p_line_id;
  -- Deciding moves no limit: place_credit_line_accept does, once Stripe is ready.
  v_limit := public.place_credit_limit(v_line.place_id, v_line.livemode);
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_limit, 'limit_after_cents', v_limit);
end;
$function$;

comment on function public.admin_decide_credit_line(uuid, text, text, uuid) is
  'MESITA-5409, MESITA-7407: approve or reject a pending balance limit request, under its row lock. Approving needs no Stripe: the limit goes live through place_credit_line_accept once Stripe takes payments. There is no end: a limit only grows.';
comment on function public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text) is
  'MESITA-6751, MESITA-7407: puts an approved balance limit live at the day''s rate, once Stripe takes payments. Asked by the server after the approval, on account.updated and on the Commerce page read, never by a click; accepted_by is the owner who sent the request.';

-- ── 4. Nothing comes with the signature ────────────────────────────────────

-- Kept until no deployed function calls it (contract-drops), refusing always.
create or replace function public.place_credit_line_include(p_place_id uuid, p_livemode boolean, p_fx_rate numeric, p_fx_date date, p_fx_source text, p_by uuid, p_by_email text, p_ip text, p_user_agent text)
 returns jsonb
 language sql
 immutable
 security definer
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select jsonb_build_object('ok', false, 'code', 'requests_closed')
$function$;

comment on function public.place_credit_line_include(uuid, boolean, numeric, date, text, uuid, text, text, text) is
  'MESITA-7407: refuses always. The Commerce account brings no amount any more; the owner requests a balance limit. To be dropped.';

-- ── 5. The guard and Admin's list read the new columns ─────────────────────

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('internal.place_credit_lines_guard()'::regprocedure,
       'new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.signed_by, new.signed_by_email, new.signed_at)',
       'new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.signed_by, new.signed_by_email, new.signed_at,
      new.raises_from_usd_cents, new.request_ip, new.request_user_agent)'),
      ('internal.place_credit_lines_guard()'::regprocedure,
       'old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.signed_by, old.signed_by_email, old.signed_at)',
       'old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.signed_by, old.signed_by_email, old.signed_at,
      old.raises_from_usd_cents, old.request_ip, old.request_user_agent)'),
      ('public.admin_credit_lines(boolean)'::regprocedure,
       '''accepted_at'', l.accepted_at,',
       '''accepted_at'', l.accepted_at, ''raises_from_usd_cents'', l.raises_from_usd_cents,')
    ) as t (fn, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.fn);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7407: % no longer reads the known way', r.fn;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

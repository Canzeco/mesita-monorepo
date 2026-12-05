-- MESITA-5906 (Genesis A5, A2, M1, B; follow-up of MESITA-5579, 5690, 5735
-- and 5848): a closed place stays closed, Admin's credit tables add up, and
-- a purchase under review cannot block a guest forever.
--
--   1. place_settings_closed_guard: while places.closed_at is set, no write
--      may leave Mesita's switches (admin_vouchers_off, admin_pay_off) off
--      false. admin-place-offers-set refuses a closed place before it writes
--      (place_closed, 409); this trigger is the same rule for every writer,
--      so a bill open stays refused (pay-bill.ts reads admin_pay_off) until
--      the place is reopened. The owner's own switches are never checked.
--   2. admin_reopen_place(place, admin, note): the explicit reopen, the one
--      writer that clears closed_at, closed_by and closed_note. Mesita's two
--      switches stay off; Admin turns each back on by hand afterwards.
--   3. admin_credit_lines: each line also carries unlined_cents, what the
--      place owes that no live line holds (outstanding less the live lines'
--      used_cents, at least zero), so Earlier lines add up to outstanding.
--   4. wallet_open_purchase: a purchase under review and never paid
--      (needs_review, paid_at null) answers a new tap as its twin for 24
--      hours from the purchase, then no more: the guest can buy again. The
--      row stays on Admin › Money issues until Admin settles it.
--
-- Additive and idempotent: create-or-replace with the same signatures and
-- grants, one new function, one trigger dropped and created again. No table,
-- column or row changes; every live place's switches already agree with its
-- closed stamp (admin_close_place set both).
--
-- Rollback: drop trigger place_settings_closed_guard on public.place_settings;
-- drop function internal.place_settings_closed_guard(),
-- public.admin_reopen_place(uuid, uuid, text); restore admin_credit_lines from
-- 20270125140200_admin_credit_lines_log.sql and wallet_open_purchase from
-- 20270126091900_welcome_once_per_phone.sql.

-- ━━━ 1. A closed place's switches stay off ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.place_settings_closed_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- Only a write that touches Mesita's switches and leaves one not off. A
  -- fresh snapshot per statement: a close committed while this write waited
  -- on the settings row is seen here.
  if (new.admin_vouchers_off is not true or new.admin_pay_off is not true)
     and (tg_op = 'INSERT'
          or new.admin_vouchers_off is distinct from old.admin_vouchers_off
          or new.admin_pay_off is distinct from old.admin_pay_off)
     and exists (select 1 from public.places p where p.id = new.place_id and p.closed_at is not null) then
    raise exception 'place_closed: place % is closed; reopen it before switching its sales back on', new.place_id
      using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function internal.place_settings_closed_guard() from public, anon, authenticated;
comment on function internal.place_settings_closed_guard() is
  'MESITA-5906: refuses (place_closed) any write that leaves place_settings.admin_vouchers_off or admin_pay_off not true while the place is closed (places.closed_at set). The owner''s switches are not checked. Reopen with admin_reopen_place first.';

drop trigger if exists place_settings_closed_guard on public.place_settings;
create trigger place_settings_closed_guard
  before insert or update of admin_vouchers_off, admin_pay_off on public.place_settings
  for each row execute function internal.place_settings_closed_guard();

-- ━━━ 2. Reopen ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_reopen_place(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_settings record;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The locks admin_close_place takes, in its order: a reopen and a close at
  -- once run one after the other.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_place.closed_at is null then
    return jsonb_build_object('ok', false, 'code', 'not_closed', 'place_id', p_place_id);
  end if;

  update public.places
     set closed_at = null, closed_by = null, closed_note = null
   where id = p_place_id;

  select s.admin_vouchers_off, s.admin_pay_off into v_settings
    from public.place_settings s where s.place_id = p_place_id;

  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'reopened_at', now(), 'reopened_by', p_admin,
                            'was_closed_at', v_place.closed_at, 'note', v_note,
                            'admin_vouchers_off', coalesce(v_settings.admin_vouchers_off, false),
                            'admin_pay_off', coalesce(v_settings.admin_pay_off, false));
end;
$function$;
revoke all on function public.admin_reopen_place(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reopen_place(uuid, uuid, text) to service_role;
comment on function public.admin_reopen_place(uuid, uuid, text) is
  'MESITA-5906: Mesita reopens a closed place: clears places.closed_at, closed_by and closed_note, under the locks admin_close_place takes. Mesita''s two switches stay as they are (off after a close); Admin turns them back on with admin-place-offers-set. Answers { ok, place_id, reopened_at, reopened_by, was_closed_at, note, admin_vouchers_off, admin_pay_off } or { ok: false, code: bad_request | note_required | not_found | not_closed }. No money moves. Called by admin-place-reopen. Service role only.';

-- ━━━ 3. Admin's credit lines add up ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, upper(p.currency) as currency, p.created_at,
           pp.name as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           public.place_credit_limit(p.id, p_livemode) as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.places pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  sales as (
    select w.place_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.place_id
  ),
  -- Each live line's use, once per place.
  chain as (
    select f.id as place_id, c.line_id, c.used_cents, c.remaining_cents
      from facts f
     cross join lateral public.place_credit_line_chain(f.id, p_livemode) c
  ),
  -- MESITA-5906: what the place owes that no live line holds (an ended
  -- line's balance beyond the live lines' room): outstanding less the live
  -- lines' use, so the live lines' used plus this equals outstanding.
  unlined as (
    select f.id as place_id,
           greatest(f.outstanding_cents - coalesce((select sum(c.used_cents) from chain c where c.place_id = f.id), 0), 0)::bigint as cents
      from facts f
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'place_id', l.place_id, 'place_name', pl.name,
        'usd_cents', l.usd_cents, 'currency', l.currency, 'local_cents', l.local_cents,
        'fx_rate', l.fx_rate, 'fx_date', l.fx_date, 'fx_source', l.fx_source,
        'fee_min_bps', l.fee_min_bps, 'fee_max_bps', l.fee_max_bps, 'fee_bps', l.fee_bps,
        'terms_version', l.terms_version, 'status', l.status,
        'signed_at', l.signed_at, 'signed_by_email', l.signed_by_email,
        'decided_at', l.decided_at, 'decision_note', l.decision_note,
        'ended_at', l.ended_at, 'end_note', l.end_note,
        'place_currency', pl.currency, 'stripe_charging', pl.stripe_charging,
        'limit_cents', pl.limit_cents, 'outstanding_cents', pl.outstanding_cents,
        'place_created_at', pl.created_at,
        'sales_30d_cents', coalesce(s.sales_30d_cents, 0),
        'refunds_90d', coalesce(s.refunds_90d, 0),
        'disputes_90d', coalesce(s.disputes_90d, 0),
        'questionnaire', l.questionnaire)
        || jsonb_build_object(
        'decided_by_email', coalesce(du.email::text, case when l.fx_source = 'manual' then l.signed_by_email end),
        'ended_by_email', eu.email::text,
        'used_cents', c.used_cents, 'remaining_cents', c.remaining_cents,
        'unlined_cents', u.cents)
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      left join sales s on s.place_id = l.place_id
      left join chain c on c.line_id = l.id
      left join unlined u on u.place_id = l.place_id
      left join auth.users du on du.id = l.decided_by
      left join auth.users eu on eu.id = l.ended_by), '[]'::jsonb));
$function$;
revoke all on function public.admin_credit_lines(boolean) from public, anon, authenticated;
grant execute on function public.admin_credit_lines(boolean) to service_role;
comment on function public.admin_credit_lines(boolean) is
  'MESITA-5409 (operator): every credit line in one livemode, pending first, each with its place''s risk signals (account age = places.created_at, Stripe charging, current limit, outstanding, 30-day voucher sales, 90-day refunds and disputes), since MESITA-5598 its questionnaire answers (null on a line sent without one), and since MESITA-5690 who decided and who ended it (decided_by_email, ended_by_email: the account''s email, null when the account is gone) and, for a live line, its used_cents and remaining_cents from place_credit_line_chain (null on a line that is not live), and since MESITA-5906 unlined_cents, what the place owes that no live line holds (outstanding less the live lines'' used_cents, at least zero), in one query. Read by admin-credit-lines-list. Service role only.';

-- ━━━ 4. A purchase under review blocks for 24 hours, not forever ━━━━━━━━━━━

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_rules boolean := p_lead -> 'welcome_rules' = 'true'::jsonb;
  -- MESITA-5783: the buyer's phone hash, only under the Welcome rules.
  v_phone_hash text := case when p_lead -> 'welcome_rules' = 'true'::jsonb
                            then nullif(p_lead ->> 'welcome_phone_hash', '') end;
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_limit bigint;
  v_lead uuid;
  v_stage text := 'lead';
  v_constraint text;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5746: Welcome is for a first time here. Only when the caller
  -- asks (the Welcome rules are on) and the basket holds a Welcome.
  if v_rules
     and exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'voucher' = 'voucher_welcome') then
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and place_id = v_place
                  and status not in ('expired', 'failed'))
       or exists (select 1 from public.pay_bills
                   where consumer_id = v_consumer and place_id = v_place and status = 'paid') then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
    -- MESITA-5783: and for a first time on this phone number here, on any
    -- account.
    if v_phone_hash is not null
       and exists (select 1 from public.wallet_purchases
                    where place_id = v_place and voucher = 'voucher_welcome'
                      and welcome_phone_hash = v_phone_hash
                      and status not in ('expired', 'failed')) then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.place_id = v_place
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before an End cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
  if v_limit is null or v_outstanding + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes,
                                         welcome_phone_hash)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window,
            case when p_lead ->> 'voucher' = 'voucher_welcome' then v_phone_hash end)
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes,
                                           welcome_phone_hash)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window,
              case when r ->> 'voucher' = 'voucher_welcome' then v_phone_hash end);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. The phone's Welcome
    -- index (MESITA-5783) is welcome_used wherever it fires; otherwise, on
    -- the lead it is the request_id (or Welcome's once index): the caller
    -- resumes; on a follower, Welcome bought meanwhile.
    get stacked diagnostics v_constraint = constraint_name;
    return jsonb_build_object('ok', false, 'code',
      case when v_constraint = 'wallet_purchases_welcome_phone_once_idx' then 'welcome_used'
           when v_stage = 'lead' then 'duplicate'
           else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
revoke all on function public.wallet_open_purchase(jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.wallet_open_purchase(jsonb, jsonb, bigint) to service_role;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5134/5145/5409/5659/5746/5848/5783/5906: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin and the lead''s pay_window_minutes, an integer 5 to 120 or NULL), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). With p_lead.welcome_rules = true and a Welcome in the basket, the guest must also be a first-timer at the place, checked inside the same lock: no purchase there that is not expired or failed, and no paid bill there; and (MESITA-5783) no live Welcome there under p_lead.welcome_phone_hash on any account; the hash is written on the Welcome row (wallet_purchases_welcome_phone_once_idx). MESITA-5848: one open purchase per guest, place, livemode and units (the lead and its followers as a multiset of vouchers): while one of the guest''s purchases with the same units has a row opening, open, or needs_review never paid (MESITA-5906: for 24 hours from the purchase, then no more), a new request_id is answered that purchase, { ok: false, code: duplicate, purchase_id, twin: true }, and nothing is written. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate (purchase_id and twin on an open twin) | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';

-- MESITA-6213 — one currency case on every money table: lower case.
--
-- Until now the wallet side (wallet_*, pay_bills, partner_commissions,
-- place_creation_payments, premier_refill_purchases) held Stripe's lower case
-- and the credit side (place_credit_lines, credit_limit_defaults,
-- loyalty_cards_contracts) held ISO upper case, so every function that joined
-- the two converted (wallet_place_outstanding lower()-ed its argument, the
-- credit readers upper()-ed places.currency, wallet_entry_link_lines upper()-ed
-- the entry's currency).
--
-- Decision (casing): lower case, as Stripe sends and takes it. Nine money
-- tables already hold it and every Stripe path compares against it; the
-- credit side is three tables with no signed row in production (0 credit
-- lines, 0 Loyalty Cards agreements, 10 default rows nothing reads), so
-- 20270126101500's reason to keep upper case (rewriting the frozen terms of
-- signed rows) no longer holds. places.currency stays ISO upper case: it is
-- the place's own attribute, written from Google's address country, and not a
-- money table; every money function reads it through lower(places.currency),
-- the one conversion left. Edge Functions answer screens in the case they did
-- before (upper case on the credit views), so no client changes.
--
-- 1. place_credit_lines, credit_limit_defaults and loyalty_cards_contracts:
--    rows lower-cased, CHECK '^[a-z]{3}$' (the wallet side's own check), and
--    the identity-rate check names 'usd'.
-- 2. The readers that converted now compare like with like:
--    place_credit_lines_live, place_credit_limit_info, admin_grant_credit_line,
--    admin_decide_credit_line, admin_credit_lines, internal.wallet_entry_link_lines.
-- 3. wallet_place_outstanding drops its lower() workaround: it takes the
--    stored case and refuses any other (22023) instead of answering 0 for a
--    currency it never stores, which would overstate a place's credit room.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.place_credit_lines, public.loyalty_cards_contracts, public.credit_limit_defaults
    in access exclusive mode;
end $lock$;

-- ━━━ 1. the credit side's rows and checks ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.place_credit_lines drop constraint if exists place_credit_lines_currency_check;
alter table public.place_credit_lines drop constraint if exists place_credit_lines_identity_fx_chk;
alter table public.credit_limit_defaults drop constraint if exists credit_limit_defaults_currency_check;
alter table public.loyalty_cards_contracts drop constraint if exists loyalty_cards_contracts_currency_check;

-- The guard triggers freeze a signed row's terms; a case change is not a
-- change of terms, so they step aside for this one statement each.
alter table public.place_credit_lines disable trigger place_credit_lines_guard;
update public.place_credit_lines set currency = lower(currency) where currency <> lower(currency);
alter table public.place_credit_lines enable trigger place_credit_lines_guard;

alter table public.loyalty_cards_contracts disable trigger loyalty_cards_contracts_append_only;
update public.loyalty_cards_contracts set currency = lower(currency) where currency <> lower(currency);
alter table public.loyalty_cards_contracts enable trigger loyalty_cards_contracts_append_only;

update public.credit_limit_defaults set currency = lower(currency) where currency <> lower(currency);

-- contract-drop-ok: unused tightening: production holds no credit line and no Loyalty Cards agreement (one place); in the minutes before the functions redeploy, a credit request or a signature written in upper case is refused with 23514 and can be sent again
alter table public.place_credit_lines add constraint place_credit_lines_currency_check
  check (currency ~ '^[a-z]{3}$');
-- contract-drop-ok: unused tightening: no identity-rate line exists in production
alter table public.place_credit_lines add constraint place_credit_lines_identity_fx_chk
  check (fx_source <> 'identity' or (currency = 'usd' and fx_rate = 1));
-- contract-drop-ok: unused tightening: no function or Edge Function reads or writes credit_limit_defaults
alter table public.credit_limit_defaults add constraint credit_limit_defaults_currency_check
  check (currency ~ '^[a-z]{3}$');
-- contract-drop-ok: unused tightening: production holds no Loyalty Cards agreement; a signature in the redeploy window is refused with 23514 and can be sent again
alter table public.loyalty_cards_contracts add constraint loyalty_cards_contracts_currency_check
  check (currency is null or currency ~ '^[a-z]{3}$');

comment on column public.place_credit_lines.currency is
  'ISO 4217 code in lower case, as every money table holds it (MESITA-6213); places.currency is upper case and is read through lower().';
comment on column public.loyalty_cards_contracts.currency is
  'ISO 4217 code in lower case, as every money table holds it (MESITA-6213).';
comment on column public.credit_limit_defaults.currency is
  'ISO 4217 code in lower case, as every money table holds it (MESITA-6213).';

-- ━━━ 2. readers compare like with like ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_credit_lines_live(p_place_id uuid, p_livemode boolean)
 returns setof public.place_credit_lines
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select l.*
    from public.place_credit_lines l
    join public.places p on p.id = l.place_id
   where l.place_id = p_place_id
     and l.livemode = p_livemode
     and l.status = 'approved'
     and l.ended_at is null
     and l.currency = lower(p.currency)
   order by l.signed_at, l.id;
$function$;

create or replace function public.place_credit_limit_info(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with place as (
    select p.id, lower(p.currency) as currency from public.places p where p.id = p_place_id
  ),
  live as (
    select * from public.place_credit_lines_live(p_place_id, p_livemode)
  ),
  fee_line as (
    -- The newest signed line; with none, the newest legacy line (500/500).
    select l.id, l.fee_min_bps, l.fee_max_bps
      from live l
     where l.fx_source <> 'manual'
     order by (l.fx_source = 'legacy'), l.signed_at desc, l.id desc
     limit 1
  ),
  defaults as (
    select coalesce((select d.voucher_fee_bps from public.cashback_defaults d where d.id), 500) as fee_bps
  )
  select jsonb_build_object(
    'limit_cents', coalesce((select sum(l.local_cents) from live l), 0)::bigint,
    'currency', pl.currency,
    'tier', 'credit_lines',
    'next', null,
    'fee_bps', case
                 when fl.id is null then d.fee_bps
                 else least(greatest(d.fee_bps, fl.fee_min_bps), fl.fee_max_bps)
               end,
    'fee_line_id', fl.id)
    from place pl
    cross join defaults d
    left join fee_line fl on true;
$function$;

create or replace function public.admin_grant_credit_line(p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_fee record;
  v_id uuid;
  v_before bigint;
begin
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_local_cents is null or p_local_cents <= 0 or p_local_cents > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(p_place_id, p_livemode);
  -- A grant never moves the fee: it copies the newest signed line's terms.
  select l.fee_min_bps, l.fee_max_bps, l.fee_bps into v_fee
    from public.place_credit_lines_live(p_place_id, p_livemode) l
   where l.fx_source in ('ecb', 'identity')
   order by l.signed_at desc, l.id desc
   limit 1;
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email,
                                         signed_at, decided_by, decided_at, decision_note)
  values (p_place_id, p_livemode, gen_random_uuid(), null, v_currency, null, null,
          'manual', p_local_cents, coalesce(v_fee.fee_min_bps, 500), coalesce(v_fee.fee_max_bps, 500),
          coalesce(v_fee.fee_bps, 500),
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'),
          'approved', p_admin, p_admin_email, now(), p_admin, now(), v_note)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'line_id', v_id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', public.place_credit_limit(p_place_id, p_livemode));
end;
$function$;

create or replace function public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_charging boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before bigint;
  v_after bigint;
begin
  if p_action not in ('approve', 'reject', 'end') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);

  if p_action in ('approve', 'reject') then
    if v_line.status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
    end if;
    if p_action = 'reject' and v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    if p_action = 'approve' then
      select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
      if v_place_currency is distinct from v_line.currency then
        return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                  'line_currency', v_line.currency, 'place_currency', v_place_currency);
      end if;
      select exists (select 1 from public.place_payment_accounts a
                      where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode)
        into v_charging;
      if not v_charging then
        return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
      end if;
    end if;
    update public.place_credit_lines
       set status = case p_action when 'approve' then 'approved' else 'rejected' end,
           decided_by = p_admin, decided_at = now(), decision_note = v_note
     where id = p_line_id;
  else
    if v_line.status <> 'approved' or v_line.ended_at is not null then
      return jsonb_build_object('ok', false, 'code', 'not_approved',
                                'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
    end if;
    if v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    update public.place_credit_lines
       set ended_at = now(), ended_by = p_admin, end_note = v_note
     where id = p_line_id;
  end if;
  v_after := public.place_credit_limit(v_line.place_id, v_line.livemode);
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_before, 'limit_after_cents', v_after);
end;
$function$;

create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, lower(p.currency) as currency, p.created_at,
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

create or replace function internal.wallet_entry_link_lines(p_entry public.wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- One entry at a time per place, and never while a buy reads the limit.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_entry.place_id::text, 0));
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line with room.
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.place_id = p_entry.place_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.status = 'approved'
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- A spend or a reversal: the oldest line that is owed, ended or not.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.place_id = p_entry.place_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;

-- ━━━ 3. wallet_place_outstanding: the stored case, or a refusal ━━━━━━━━━━━━━━━━

-- contract-drop-ok: unused tightening: every SQL caller passes lower case; the one Edge Function caller that passed upper case (business payments page) is fixed in this PR, and for the minutes before it redeploys that page answers its usual retryable error
create or replace function public.wallet_place_outstanding(p_place_id uuid, p_currency text, p_livemode boolean)
 returns integer
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- MESITA-6213: money tables hold lower case only. Any other spelling would
  -- match no row and answer 0, overstating the place's credit room.
  if p_currency is null or p_currency !~ '^[a-z]{3}$' then
    raise exception 'wallet_place_outstanding: currency must be a lower-case ISO 4217 code, got %', coalesce(p_currency, 'null')
      using errcode = '22023';
  end if;
  return (
    coalesce((select sum(amount_cents) from public.wallet_entries
               where place_id = p_place_id and currency = p_currency and livemode = p_livemode), 0)
    + coalesce((select sum(amount_cents) from public.wallet_gifts
               where place_id = p_place_id and currency = p_currency and livemode = p_livemode
                 and status = 'open'), 0)
    -- MESITA-5134: credit still being paid (price and bonus), so two buys at
    -- once both count. MESITA-5659: for the row's own pay window (NULL = the
    -- ten minutes of a row opened before the key was read) plus 20 minutes,
    -- the settle cron's margin; a row older than that is the settle cron's.
    + coalesce((select sum(amount_cents + coalesce(bonus_cents, 0)) from public.wallet_purchases
               where place_id = p_place_id and currency = p_currency and livemode = p_livemode
                 and status in ('opening', 'open')
                 and created_at > now() - make_interval(mins => coalesce(pay_window_minutes, 10) + 20)), 0)
  )::integer;
end;
$function$;

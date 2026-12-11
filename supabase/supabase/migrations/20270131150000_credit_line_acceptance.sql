-- MESITA-6751 (6702 B) — a credit line is live only after the owner accepts it.
--
-- Pato, 2026-12-11 (MESITA-6702): the Credit Account is the one signature.
-- A line goes request (no signature) → Mesita approves → the owner accepts
-- the amount with one recorded click, and only then are the rate, the local
-- amount and the terms fixed and the line live. The amount is calculated in
-- US dollars and fixed in the place's currency at the ECB rate of the day the
-- owner accepts it.
--
-- 1. Columns: accepted_at, accepted_by, accepted_by_email, accepted_ip,
--    accepted_user_agent, the record of the click. Only an approved line is
--    accepted (CHECK).
-- 2. A line born approved (a grant, a carry-over) is accepted at birth: a
--    before-insert trigger stamps it. The request door inserts pending only.
-- 3. The guard: the request (place, mode, request id, US$ size, currency, fee
--    terms, requester, questionnaire) never changes. The terms the owner
--    accepts (fx_rate, fx_date, fx_source, local_cents, terms_version,
--    text_sha256) change once, in the update that accepts an approved,
--    not-ended line, and never after. An acceptance never changes.
-- 4. Lines already approved keep their stored numbers and count as accepted
--    at their approval (backfill, guard set aside for that one statement).
-- 5. Live = approved, accepted, not ended (place_credit_lines_live, so
--    place_credit_limit(_info), place_credit_line_chain and the buy's gate
--    follow), and the ledger draws only on accepted lines
--    (internal.wallet_entry_link_lines).
-- 6. place_credit_line_accept: the one writer of an acceptance, under the
--    row lock, called by business-credit-line-accept.
-- 7. admin_credit_lines answers accepted_at and who accepted.
--
-- Additive: nullable columns, a CHECK every row passes after the backfill,
-- functions replaced with the same signatures. An approved line that was
-- live stays live (backfill first, then the readers). Safe to run twice.
--
-- Rollback: restore place_credit_lines_live and
-- internal.wallet_entry_link_lines from 20270128113700, the guard from
-- 20270126092700 and admin_credit_lines from 20270128113700; drop
-- place_credit_line_accept, the insert trigger and its function, then the
-- CHECK and the columns.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.place_credit_lines in share row exclusive mode;
end $lock$;

-- ━━━ 1. The columns ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.place_credit_lines
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_by uuid,
  add column if not exists accepted_by_email text,
  add column if not exists accepted_ip text check (accepted_ip is null or length(accepted_ip) <= 100),
  add column if not exists accepted_user_agent text check (accepted_user_agent is null or length(accepted_user_agent) <= 400);

comment on column public.place_credit_lines.accepted_at is
  'MESITA-6751: when the owner accepted the approved amount (one recorded click, business-credit-line-accept); the line is live from then. A granted or carried-over line is accepted at birth; a line approved before 6751 at its approval. Null on a pending, rejected or withdrawn line and on an approved one still waiting for the owner.';
comment on column public.place_credit_lines.accepted_by is
  'MESITA-6751: who accepted, a plain uuid with no foreign key: the record outlives the account (as signed_by).';
comment on column public.place_credit_lines.accepted_by_email is
  'MESITA-6751: the acceptor''s email at the time, the snapshot that stays readable.';
comment on column public.place_credit_lines.accepted_ip is
  'MESITA-6751: the acceptor''s address as the platform saw it (signerIp), part of the record of the click.';
comment on column public.place_credit_lines.accepted_user_agent is
  'MESITA-6751: the acceptor''s user agent, at most 400 characters.';
comment on column public.place_credit_lines.signed_by is
  'Who sent the request (MESITA-6751: a request carries no signature; the Credit Account is the signature), or the admin who granted the line. A plain uuid with no foreign key on purpose: the record outlives the account (MESITA-6197).';
comment on column public.place_credit_lines.signed_at is
  'When the request was sent (or the line granted or carried over). The chain''s order: oldest line first by signed_at, then id.';

-- ━━━ 2. Born approved is accepted at birth ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.place_credit_lines_born_accepted()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if new.status = 'approved' and new.accepted_at is null then
    new.accepted_at := coalesce(new.decided_at, now());
    new.accepted_by := coalesce(new.accepted_by, new.decided_by, new.signed_by);
    new.accepted_by_email := coalesce(new.accepted_by_email, new.signed_by_email);
  end if;
  return new;
end;
$function$;
revoke all on function internal.place_credit_lines_born_accepted() from public, anon, authenticated;
comment on function internal.place_credit_lines_born_accepted() is
  'MESITA-6751: a line inserted already approved (admin_grant_credit_line, a carry-over) is Mesita''s own and has no owner click to wait for: it is accepted at its decision time. A request is inserted pending and is accepted only through place_credit_line_accept.';

drop trigger if exists place_credit_lines_born_accepted on public.place_credit_lines;
create trigger place_credit_lines_born_accepted
  before insert on public.place_credit_lines
  for each row execute function internal.place_credit_lines_born_accepted();

-- ━━━ 3. The guard ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- The function of 20270126092700_credit_line_decision_seen.sql with the
-- frozen set split in two (the request, and the terms fixed at acceptance)
-- and the acceptance's own rules. The trigger itself is unchanged.

create or replace function internal.place_credit_lines_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_accepting boolean := old.accepted_at is null and new.accepted_at is not null;
begin
  -- The request: never changes.
  if (new.place_id, new.livemode, new.request_id, new.usd_cents, new.currency,
      new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.signed_by, new.signed_by_email, new.signed_at)
     is distinct from
     (old.place_id, old.livemode, old.request_id, old.usd_cents, old.currency,
      old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.signed_by, old.signed_by_email, old.signed_at) then
    raise exception 'a credit line''s signed terms never change' using errcode = '23514';
  end if;
  -- MESITA-6751: the acceptance happens once, on an approved line that has
  -- not ended, and is never edited or taken back.
  if old.accepted_at is not null
     and (new.accepted_at, new.accepted_by, new.accepted_by_email, new.accepted_ip, new.accepted_user_agent)
         is distinct from
         (old.accepted_at, old.accepted_by, old.accepted_by_email, old.accepted_ip, old.accepted_user_agent) then
    raise exception 'a credit line''s acceptance never changes' using errcode = '23514';
  end if;
  if v_accepting
     and (old.status <> 'approved' or new.status <> 'approved' or old.ended_at is not null or new.ended_at is not null) then
    raise exception 'a credit line is accepted once, after approval and before it ends' using errcode = '23514';
  end if;
  if not v_accepting and old.accepted_at is null
     and (new.accepted_by, new.accepted_by_email, new.accepted_ip, new.accepted_user_agent)
         is distinct from
         (old.accepted_by, old.accepted_by_email, old.accepted_ip, old.accepted_user_agent) then
    raise exception 'a credit line''s acceptance is written whole, with its time' using errcode = '23514';
  end if;
  -- The terms the owner accepts: fixed in the accepting update, then never.
  if not v_accepting
     and (new.fx_rate, new.fx_date, new.fx_source, new.local_cents, new.terms_version, new.text_sha256)
         is distinct from
         (old.fx_rate, old.fx_date, old.fx_source, old.local_cents, old.terms_version, old.text_sha256) then
    raise exception 'a credit line''s signed terms never change' using errcode = '23514';
  end if;
  -- MESITA-5598: null → answers is refused too, so a line sent without a
  -- questionnaire never gains one later.
  if new.questionnaire is distinct from old.questionnaire then
    raise exception 'a credit line''s questionnaire answers never change' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and old.status <> 'pending' then
    raise exception 'a credit line leaves pending once (% → %)', old.status, new.status using errcode = '23514';
  end if;
  -- MESITA-5737: a decision, once made, is the record the owner is told.
  if old.status <> 'pending'
     and (new.decided_by, new.decided_at, new.decision_note)
         is distinct from (old.decided_by, old.decided_at, old.decision_note) then
    raise exception 'a credit line''s decision never changes' using errcode = '23514';
  end if;
  -- MESITA-5737: the read stamp moves once, null → a time, on a line already
  -- approved or rejected, in an update that leaves the status alone.
  if new.decision_seen_at is distinct from old.decision_seen_at
     and (old.decision_seen_at is not null
          or new.decision_seen_at is null
          or old.status not in ('approved', 'rejected')
          or new.status is distinct from old.status) then
    raise exception 'a credit line''s decision is read once, after it is made' using errcode = '23514';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended credit line stays ended' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function internal.place_credit_lines_guard() from public, anon, authenticated;

-- ━━━ 4. Lines approved before today were accepted at their approval ━━━━━━━━━

alter table public.place_credit_lines disable trigger place_credit_lines_guard;
update public.place_credit_lines
   set accepted_at = coalesce(decided_at, signed_at),
       accepted_by = coalesce(decided_by, signed_by),
       accepted_by_email = signed_by_email
 where status = 'approved'
   and accepted_at is null;
alter table public.place_credit_lines enable trigger place_credit_lines_guard;

alter table public.place_credit_lines drop constraint if exists place_credit_lines_accepted_is_approved_chk;
alter table public.place_credit_lines add constraint place_credit_lines_accepted_is_approved_chk
  check (accepted_at is null or status = 'approved');

-- ━━━ 5. Live means accepted ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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
     and l.accepted_at is not null
     and l.ended_at is null
     and l.currency = lower(p.currency)
   order by l.signed_at, l.id;
$function$;
comment on function public.place_credit_lines_live(uuid, boolean) is
  'MESITA-5409, MESITA-6751: the lines that make a place''s limit in one livemode, oldest first (signed_at, id): approved, accepted by the owner, not ended, in the place''s currency. An approved line waiting for the owner adds nothing. Service role only.';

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
    -- Issuance: the oldest live line with room (MESITA-6751: accepted only).
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.place_id = p_entry.place_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.status = 'approved'
         and l.accepted_at is not null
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

-- ━━━ 6. The owner accepts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_credit_line_accept(
  p_line_id uuid, p_place_id uuid, p_livemode boolean,
  p_fx_rate numeric, p_fx_date date, p_fx_source text, p_local_cents bigint, p_terms_version text,
  p_by uuid, p_by_email text, p_ip text, p_user_agent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_sha text;
  v_before bigint;
begin
  select * into v_line from public.place_credit_lines
   where id = p_line_id and place_id = p_place_id and livemode = p_livemode
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- A second click (another tab, a retry) answers the acceptance on record.
  if v_line.accepted_at is not null then
    return jsonb_build_object('ok', true, 'replay', true, 'line_id', v_line.id);
  end if;
  if v_line.status <> 'approved' or v_line.ended_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_approved',
                              'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
  end if;
  if v_line.fx_source not in ('ecb', 'identity') or p_fx_source is distinct from v_line.fx_source then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
  if v_place_currency is distinct from v_line.currency then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                              'line_currency', v_line.currency, 'place_currency', v_place_currency);
  end if;
  if not exists (select 1 from public.place_payment_accounts a
                  where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode) then
    return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
  end if;
  select sha256 into v_sha from public.credit_terms where version = p_terms_version;
  if v_sha is null or p_local_cents is null or p_local_cents <= 0 or p_fx_rate is null or p_fx_rate <= 0
     or p_fx_date is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);
  update public.place_credit_lines
     set fx_rate = p_fx_rate, fx_date = p_fx_date, fx_source = p_fx_source, local_cents = p_local_cents,
         terms_version = p_terms_version, text_sha256 = v_sha,
         accepted_at = now(), accepted_by = p_by, accepted_by_email = p_by_email,
         accepted_ip = left(p_ip, 100), accepted_user_agent = left(p_user_agent, 400)
   where id = v_line.id;
  return jsonb_build_object('ok', true, 'replay', false, 'line_id', v_line.id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', public.place_credit_limit(v_line.place_id, v_line.livemode));
end;
$function$;
revoke all on function public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)
  to service_role;
comment on function public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text) is
  'MESITA-6751: the owner accepts an approved line, under the row lock: the day''s rate, its date and source, the local amount and the terms version (its sha256 read from credit_terms) are fixed on the row with who clicked, when, from where; the line is live from then. Refuses a line that is not this place''s in this mode (not_found), not approved or ended (not_approved), in a currency that is no longer the place''s (currency_mismatch), or whose place''s Stripe no longer charges (stripe_not_charging). A line already accepted answers { ok, replay: true }. Called by business-credit-line-accept. Service role only.';

-- ━━━ 7. Admin reads the acceptance ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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
        'accepted_at', l.accepted_at,
        'accepted_by_email', l.accepted_by_email,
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

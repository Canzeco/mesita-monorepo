-- MESITA-7767 — An advance names who was paid: one payee, the place's own
-- Stripe account.
--
-- special_advances stored what Mesita paid a place and never whom. Business
-- then guessed the payee from the date staff recorded it, so a payment
-- recorded after a place changed hands showed its amount to the new owner.
--
--   payee_stripe_account_id   the place's own Stripe account
--                             (place_payment_accounts) in the advance's mode,
--                             confirmed by the place's owner, when the advance
--                             was recorded. Required, sent by the admin who
--                             read it, and checked again by a trigger on every
--                             insert, whoever writes it.
--   payee_owner_id            the owner who held that account then. Stamped
--                             by the same trigger; a value written is ignored.
--
-- Neither ever changes (internal.special_advances_guard).
--
-- NO BACKFILL. A payee is never invented for money already recorded: this
-- migration REFUSES TO RUN while special_advances holds any row, test-mode
-- rows included. Special is built and switched off, and this turns nothing on.
--
-- The window between this migration and the functions' deploy: the Edge
-- Function on main sends six arguments. The six-argument form is dropped and
-- the new one takes the payee as a seventh, defaulted to null, so that call
-- still resolves and is answered { ok: false, code: 'payee_required' } with
-- nothing written. (The flag special_vouchers is off, so that door answers
-- special_off before it calls anything at all.)
--
-- Functions redefined whole, each from its newest text (20270211180200):
--   internal.special_advances_guard   + the payee never changes.
--   public.special_advance_record     + p_payee_stripe_account_id and its four refusals.
--   public.special_advances_list      + each advance's payee, each place's payee now.
--
-- Rollback (loses the payee of every advance recorded after this ran, and
-- nothing else): drop trigger special_advances_payee, drop
-- internal.special_advances_payee() and internal.special_payee(uuid, boolean),
-- drop the seven-argument special_advance_record, drop the two columns, then
-- re-run internal.special_advances_guard, special_advance_record (six
-- arguments) and special_advances_list with their revokes, grants and
-- comments from 20270211180200_special_advances.sql.

-- ── 1. Never over existing money ───────────────────────────────────────────

-- (A row written between this count and the ALTER below is refused all the
-- same: a NOT NULL column with no default cannot be added to a table that
-- holds a row.)
do $guard$
declare
  v_rows bigint;
begin
  select count(*) into v_rows from public.special_advances;
  if v_rows > 0 then
    raise exception 'MESITA-7767: special_advances holds % row(s). This migration adds a required payee and backfills nothing: it never invents who was paid. Decide each row''s payee by hand first.', v_rows;
  end if;
end
$guard$;

-- ── 2. The payee ───────────────────────────────────────────────────────────

-- No function on main inserts into special_advances: the two that name it
-- (business advances-list, the wallet reconcile) only read. Its one writer is
-- special_advance_record, redefined below in this same migration.
-- contract-drop-ok: unused no Edge Function on main inserts into special_advances; its only writer is the SQL function this migration redefines
alter table public.special_advances
  add column payee_stripe_account_id text not null,
  add column payee_owner_id uuid not null,
  add constraint special_advances_payee_check check (payee_stripe_account_id ~ '^acct_');

comment on column public.special_advances.payee_stripe_account_id is
  'MESITA-7767: who was paid, the one payee of this advance: the place''s own Stripe account (place_payment_accounts) in this advance''s mode, confirmed by its owner, when the advance was recorded. Checked on insert (internal.special_advances_payee); never changes. Admin only: never sent to a place.';
comment on column public.special_advances.payee_owner_id is
  'MESITA-7767: the owner (consumer id) who held the payee account when the advance was recorded. Stamped on insert; a value written is ignored; never changes. Business shows the amounts of an advance to this owner only. No foreign key: a record of who, kept after the account is gone.';

create index special_advances_payee_idx on public.special_advances (payee_stripe_account_id);

-- The account an advance of this place and mode is paid to now, and why there
-- is none. One row, always.
create function internal.special_payee(p_place_id uuid, p_livemode boolean)
 returns table (stripe_account_id text, owner_id uuid, stop text)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case when x.stop is null then x.account end,
         case when x.stop is null then x.owner end,
         x.stop
    from (select a.stripe_account_id as account, a.owner_id as owner,
                 case when a.place_id is null or a.stripe_account_id !~ '^acct_' then 'no_payee_account'
                      when a.owner_id is null or not a.owner_confirmed then 'payee_not_confirmed'
                 end as stop
            from (select p_place_id as id) q
            left join public.place_payment_accounts a on a.place_id = q.id and a.livemode = p_livemode) x;
$function$;
revoke all on function internal.special_payee(uuid, boolean) from public, anon, authenticated;
comment on function internal.special_payee(uuid, boolean) is
  'MESITA-7767: the one account an advance of this place and Stripe mode is paid to now: the place''s current Stripe account in that mode and the owner who holds it. stop says why there is none: no_payee_account (no real Stripe account in that mode) or payee_not_confirmed (the place has no owner, or its owner has not confirmed the account since the place changed hands); then the other two are null.';

create function internal.special_advances_payee()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  p record;
begin
  -- No payee at all: the column's NOT NULL refuses the row.
  if new.payee_stripe_account_id is null then
    return new;
  end if;
  select * into p from internal.special_payee(new.place_id, new.livemode);
  if p.stop is not null or p.stripe_account_id is distinct from new.payee_stripe_account_id then
    raise exception 'special_advances_payee: the payee must be the place''s own Stripe account in this mode, confirmed by its owner'
      using errcode = 'check_violation';
  end if;
  new.payee_owner_id := p.owner_id;
  return new;
end;
$function$;
revoke all on function internal.special_advances_payee() from public, anon, authenticated;
comment on function internal.special_advances_payee() is
  'MESITA-7767: BEFORE INSERT on special_advances. Refuses (23514) a payee that is not internal.special_payee''s account for the row''s place and mode, and stamps payee_owner_id with the owner who holds it. A row with no payee is left to the column''s NOT NULL (23502).';
create trigger special_advances_payee before insert on public.special_advances
  for each row execute function internal.special_advances_payee();

create or replace function internal.special_advances_guard()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if (new.place_id, new.livemode, new.paid_cents, new.face_cents, new.currency, new.paid_reference, new.created_by, new.created_at,
      new.payee_stripe_account_id, new.payee_owner_id)
     is distinct from
     (old.place_id, old.livemode, old.paid_cents, old.face_cents, old.currency, old.paid_reference, old.created_by, old.created_at,
      old.payee_stripe_account_id, old.payee_owner_id) then
    raise exception 'special_advances: what was paid, who was paid and what it bought never change' using errcode = 'check_violation';
  end if;
  if old.status = 'closed' and new.status <> 'closed' then
    raise exception 'special_advances: a closed advance stays closed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
comment on function internal.special_advances_guard() is
  'MESITA-7718, MESITA-7767: BEFORE UPDATE on special_advances. The place, the mode, what was paid, the face, the currency, the reference and the payee (account and owner) never change; closed is final.';

-- ── 3. Recording one ───────────────────────────────────────────────────────

drop function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid);

create function public.special_advance_record(p_place_id uuid, p_livemode boolean, p_paid_cents bigint, p_face_cents bigint, p_paid_reference text, p_admin uuid,
                                              p_payee_stripe_account_id text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_reference text := nullif(btrim(coalesce(p_paid_reference, '')), '');
  v_payee text := nullif(btrim(coalesce(p_payee_stripe_account_id, '')), '');
  v_face bigint := coalesce(p_face_cents, p_paid_cents * 2);
  v_currency text;
  v_account uuid;
  v_limit bigint;
  v_total_limit bigint;
  v_outstanding bigint;
  v_line_currency text;
  v_dup uuid;
  v_max bigint;
  u record;
  y record;
  v_id uuid;
begin
  if p_place_id is null or p_livemode is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_paid_cents is null or p_paid_cents <= 0 or p_paid_cents > 100000000000
     or v_face < p_paid_cents or v_face > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  -- Who was paid is said by the admin who read it, never assumed here.
  if v_payee is null then
    return jsonb_build_object('ok', false, 'code', 'payee_required');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The place's money lock: no sale and no other advance moves the sums below.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  v_account := internal.commerce_account_open_id(p_place_id);
  if v_account is null then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- One payee: the place's own Stripe account in this mode, confirmed by its
  -- owner, and the one the admin read.
  select * into y from internal.special_payee(p_place_id, p_livemode);
  if y.stop is not null then
    return jsonb_build_object('ok', false, 'code', y.stop);
  end if;
  if y.stripe_account_id <> v_payee then
    return jsonb_build_object('ok', false, 'code', 'payee_mismatch', 'payee_stripe_account_id', y.stripe_account_id);
  end if;
  -- The mode is the special line's: an advance exists only under a live
  -- special line of that mode, in the place's currency.
  v_limit := coalesce(public.place_special_limit(p_place_id, p_livemode), 0);
  if v_limit <= 0 then
    select l.currency into v_line_currency
      from public.place_credit_lines l
     where l.commerce_account_id = v_account and l.livemode = p_livemode and l.kind = 'special'
       and l.status = 'approved' and l.accepted_at is not null and l.ended_at is null
       and l.currency <> v_currency
     order by l.signed_at, l.id
     limit 1;
    if v_line_currency is not null then
      return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                'line_currency', v_line_currency, 'place_currency', v_currency);
    end if;
    return jsonb_build_object('ok', false, 'code', 'no_special_line');
  end if;
  select a.id into v_dup from public.special_advances a
   where a.place_id = p_place_id and a.livemode = p_livemode and a.paid_reference = v_reference;
  if v_dup is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference', 'advance_id', v_dup);
  end if;
  -- What the Special capacity already carries, plus this face, never passes
  -- the live special limit; and everything the place owes plus this face
  -- never passes the two limits together (the summed check).
  select * into u from internal.special_use(v_account, v_currency, p_livemode);
  v_total_limit := coalesce(public.place_credit_limit(p_place_id, p_livemode), 0) + v_limit;
  v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);
  v_max := greatest(least(v_limit - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents,
                          v_total_limit - v_outstanding), 0);
  if v_face > v_max then
    return jsonb_build_object('ok', false, 'code', 'special_limit_exceeded',
      'limit_cents', v_limit, 'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
      'open_face_cents', u.open_face_cents, 'requested_face_cents', v_face, 'max_face_cents', v_max,
      'outstanding_cents', v_outstanding, 'total_limit_cents', v_total_limit);
  end if;
  begin
    -- created_at is the clock's, not the transaction's: "the oldest advance"
    -- is the one recorded first, even for two recorded in one transaction.
    -- payee_owner_id is the trigger's: it reads the account again.
    insert into public.special_advances (place_id, commerce_account_id, livemode, paid_cents, face_cents, currency,
                                         paid_reference, status, created_by, created_at, payee_stripe_account_id)
    values (p_place_id, v_account, p_livemode, p_paid_cents, v_face, v_currency, v_reference,
            internal.special_status_fit(v_face, 0, v_currency), p_admin, clock_timestamp(), v_payee)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference');
  end;
  -- The audit row names the advance, its amounts and its payee, never the reference.
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('create', 'succeeded', p_place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-record',
    jsonb_build_object('special_advance_id', v_id, 'action', 'record', 'livemode', p_livemode,
                       'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
                       'payee_stripe_account_id', v_payee));
  return jsonb_build_object('ok', true, 'advance_id', v_id, 'place_id', p_place_id, 'livemode', p_livemode,
    'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
    'payee_stripe_account_id', v_payee,
    'status', (select a.status from public.special_advances a where a.id = v_id),
    'limit_cents', v_limit, 'max_face_cents', v_max - v_face);
end;
$function$;
revoke all on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid, text) from public, anon, authenticated;
grant execute on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid, text) to service_role;
comment on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid, text) is
  'MESITA-7718, MESITA-7767 (operator): records an advance, what Mesita paid a place (p_paid_cents), the credit it may sell for it (p_face_cents; null = twice the payment) and who was paid (p_payee_stripe_account_id: the place''s own Stripe account in that mode, as the admin read it), under the place''s money lock. It moves no money: the payment was made elsewhere and p_paid_reference names it. Codes: bad_request, bad_amount, reference_required, payee_required (no payee sent, which is every call of the six-argument form), not_found, no_account (no open Commerce account), no_payee_account (the place has no real Stripe account in that mode), payee_not_confirmed (the place has no owner, or its owner has not confirmed the Stripe account), payee_mismatch (the payee sent is not the place''s account now; with payee_stripe_account_id), no_special_line (no live special line in that mode), currency_mismatch (the special line is in another currency than the place; with line_currency and place_currency), duplicate_reference (with advance_id), special_limit_exceeded (credit linked to the special lines + Special credit being paid + the face open advances may still sell + this face would pass the live special limit, or everything owed + this face would pass the two limits together; with limit_cents, linked_owed_cents, in_flight_cents, open_face_cents, requested_face_cents, max_face_cents, outstanding_cents, total_limit_cents). Writes an audit row without the reference. Called by admin-special-advance-record. Service role only.';

-- ── 4. Admin's list carries the payee ──────────────────────────────────────

create or replace function public.special_advances_list(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with adv as (
    select a.* from public.special_advances a
     where a.livemode = p_livemode and (p_place_id is null or a.place_id = p_place_id)
  ),
  pl as (
    select p.id, p.name, lower(p.currency) as currency,
           internal.commerce_account_open_id(p.id) as account_id,
           internal.special_place_stop(p.id, p_livemode) as stop,
           coalesce(public.place_special_limit(p.id, p_livemode), 0) as limit_cents,
           internal.special_voucher_credit('special_small', p.currency) as small_cents,
           internal.special_voucher_credit('special_big', p.currency) as big_cents,
           y.stripe_account_id as payee_account, y.stop as payee_stop
      from public.places p
      left join lateral internal.special_payee(p.id, p_livemode) y on true
     where p.id = p_place_id or p.id in (select place_id from adv)
  ),
  sw as (
    select internal.collect_special_share() as collect,
           coalesce((select (c.feature_flags -> 'special_vouchers') = 'true'::jsonb
                       from public.app_config c where c.id = 1), false) as flag_on
  )
  select jsonb_build_object(
    'ok', true,
    'livemode', p_livemode,
    'flag_on', (select flag_on from sw),
    'collect_special_share', (select collect from sw),
    'config', jsonb_build_object('bonus_bps', internal.special_config_bps('bonus_bps'),
                                 'place_share_bps', internal.special_config_bps('place_share_bps')),
    -- One row per place: its Special capacity, what uses it, and every input
    -- of "does it sell now" (stop is null and both switches are on).
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
               'place_id', pl.id, 'place_name', pl.name, 'currency', pl.currency,
               'limit_cents', pl.limit_cents,
               'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
               'open_face_cents', u.open_face_cents,
               'max_face_cents', greatest(pl.limit_cents - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents, 0),
               'stop', pl.stop,
               'selling', pl.stop is null and (select collect and flag_on from sw),
               -- Who a new advance is paid to, or why none can be recorded.
               'payee_stripe_account_id', pl.payee_account,
               'payee_stop', pl.payee_stop,
               'share_owed_cents', coalesce((select sum(w.share_owed_cents) from public.wallet_purchases w
                                              where w.place_id = pl.id and w.livemode = p_livemode
                                                and w.special_advance_id is not null), 0),
               'share_return_owed_cents', coalesce((select sum(w.share_return_owed_cents) from public.wallet_purchases w
                                                     where w.place_id = pl.id and w.livemode = p_livemode
                                                       and w.special_advance_id is not null), 0))
             order by pl.name, pl.id)
        from pl
        left join lateral internal.special_use(pl.account_id, pl.currency, p_livemode) u on true), '[]'::jsonb),
    'advances', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'place_id', a.place_id, 'place_name', pl.name,
               'commerce_account_id', a.commerce_account_id, 'livemode', a.livemode,
               'paid_cents', a.paid_cents, 'face_cents', a.face_cents, 'sold_cents', a.sold_cents,
               'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0),
               'over_face_cents', greatest(a.sold_cents - a.face_cents, 0),
               'currency', a.currency, 'paid_reference', a.paid_reference,
               'payee_stripe_account_id', a.payee_stripe_account_id, 'payee_owner_id', a.payee_owner_id,
               'status', a.status, 'closed_reason', a.closed_reason, 'closed_at', a.closed_at,
               'created_by', a.created_by, 'created_at', a.created_at, 'updated_at', a.updated_at,
               -- This advance sells now: its own status, its place and the switches.
               'selling', a.status = 'selling' and a.commerce_account_id = pl.account_id
                          and pl.stop is null and (select collect and flag_on from sw),
               'special_small_left', case when a.status = 'selling'
                 then coalesce((greatest(a.face_cents - a.sold_cents, 0) / nullif(pl.small_cents, 0))::integer, 0) else 0 end,
               'special_big_left', case when a.status = 'selling'
                 then coalesce((greatest(a.face_cents - a.sold_cents, 0) / nullif(pl.big_cents, 0))::integer, 0) else 0 end,
               'purchases', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', w.id, 'voucher', w.voucher, 'status', w.status,
                          'amount_cents', w.amount_cents, 'bonus_cents', coalesce(w.bonus_cents, 0),
                          'credit_cents', w.amount_cents::bigint + coalesce(w.bonus_cents, 0),
                          'given_back_cents', w.given_back_cents,
                          'share_cents', w.application_fee_cents, 'fee_collected', w.fee_collected,
                          'fee_refunded_cents', w.fee_refunded_cents, 'refunded_cents', w.refunded_cents,
                          'share_owed', coalesce(w.share_owed_cents, 0),
                          'share_return_owed', coalesce(w.share_return_owed_cents, 0),
                          'share_return_settled_cents', w.share_return_settled_cents,
                          'share_return_settled_at', w.share_return_settled_at,
                          'share_return_reference', w.share_return_reference,
                          'created_at', w.created_at, 'paid_at', w.paid_at)
                        order by w.created_at desc, w.id)
                   from public.wallet_purchases w
                  where w.special_advance_id = a.id), '[]'::jsonb))
             order by a.created_at desc, a.id)
        from adv a
        join pl on pl.id = a.place_id), '[]'::jsonb));
$function$;
comment on function public.special_advances_list(uuid, boolean) is
  'MESITA-7718, MESITA-7767 (operator): the advances of one place, or of every place when p_place_id is null, in one Stripe mode, newest first. Answers { ok, livemode, flag_on, collect_special_share, config, places, advances }. places: one row per place with its live special limit, what uses it (linked_owed_cents, in_flight_cents, open_face_cents), max_face_cents (the largest face a new advance may have by the special limit), stop (why it sells none now, or null) and selling (stop is null and both switches on), payee_stripe_account_id (the place''s own Stripe account a new advance is paid to) or payee_stop (why none can be recorded: no_payee_account, payee_not_confirmed), and the place''s open share_owed_cents and share_return_owed_cents. advances: each with its amounts, remaining_face_cents, over_face_cents (a late payment past the face), status, selling, special_small_left, special_big_left, paid_reference, its payee (payee_stripe_account_id, payee_owner_id) and its purchases, each with share_owed and share_return_owed. Admin only: it carries the references and the payees. Called by admin-special-advances-list. Service role only.';

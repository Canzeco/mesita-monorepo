-- MESITA-5579 (Genesis A5, build task 2): Mesita can close a place. Sales
-- stop, and a statement shows what the place owes, guest by guest.
--
-- A place that closes owes Mesita, in money, the credit its guests hold
-- there, at face value (MX$1 per credit). No money moves here and nothing is
-- collected: the statement is what Mesita reads to make guests whole.
--
--   places.closed_at / closed_by / closed_note   who closed it, when, why
--   admin_close_place(place, admin, note)         the one writer of the three,
--       and in the same transaction both of Mesita's switches off
--       (place_settings.admin_vouchers_off, admin_pay_off, MESITA-5557), with
--       the same stamp admin-place-offers-set writes: one mechanism stops
--       sales, and every gate that reads those switches refuses a voucher
--       buy and a bill open from the commit on.
--   admin_place_closure_statement(place, livemode)  the amount owed and each
--       guest's balance at the place.
--
-- Additive and idempotent: three nullable columns (catalog-only, no
-- rewrite), every live place reads as open. The columns are EF-only: anon
-- and authenticated read places through a column grant that does not name
-- them (20261203070000_places_split.sql). Both functions are service role
-- only; admin-place-close and admin-place-closure-statement-get call them.

alter table public.places
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid,
  add column if not exists closed_note text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'places_closed_note_len'
       and conrelid = 'public.places'::regclass
  ) then
    alter table public.places
      add constraint places_closed_note_len
      check (closed_note is null or length(closed_note) <= 500);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'places_closed_shape'
       and conrelid = 'public.places'::regclass
  ) then
    -- Closed means all three; open means none.
    alter table public.places
      add constraint places_closed_shape
      check ((closed_at is null) = (closed_by is null) and (closed_at is null) = (closed_note is null));
  end if;
end $$;

comment on column public.places.closed_at is
  'MESITA-5579: when Mesita closed this place (null = open). Written only by admin_close_place.';
comment on column public.places.closed_by is
  'MESITA-5579: the super-admin (auth user id) who closed this place.';
comment on column public.places.closed_note is
  'MESITA-5579: why Mesita closed this place (1 to 500 characters).';

-- ━━━ 1. Close ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_close_place(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_now timestamptz := now();
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;

  -- The purchase lock a voucher buy takes (wallet_open_purchase, and
  -- pay_bill_pay since MESITA-5875) first, in the same order they take it:
  -- a buy that holds it finishes before the close and is then in flight on
  -- the statement. A buy that read the switch before the close may still
  -- open its purchase after it; it too is in flight on the live statement,
  -- so its money is counted. Then the place row (no key update: a purchase row's
  -- foreign key share lock never waits on it). Two closes at once: the
  -- second reads the first's commit and answers already_closed.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_place.closed_at is not null then
    return jsonb_build_object('ok', false, 'code', 'already_closed', 'place_id', p_place_id,
                              'closed_at', v_place.closed_at, 'closed_by', v_place.closed_by,
                              'closed_note', v_place.closed_note);
  end if;

  update public.places
     set closed_at = v_now, closed_by = p_admin, closed_note = v_note
   where id = p_place_id;

  -- Mesita's two switches, as admin-place-offers-set writes them (the stamp
  -- included). A place always has its settings row (places_children_init);
  -- the insert covers one that does not.
  insert into public.place_settings (place_id, admin_vouchers_off, admin_pay_off,
                                     admin_offers_by, admin_offers_at, admin_offers_note)
  values (p_place_id, true, true, p_admin, v_now, v_note)
  on conflict (place_id) do update
     set admin_vouchers_off = true,
         admin_pay_off = true,
         admin_offers_by = excluded.admin_offers_by,
         admin_offers_at = excluded.admin_offers_at,
         admin_offers_note = excluded.admin_offers_note;

  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'closed_at', v_now, 'closed_by', p_admin,
                            'closed_note', v_note, 'admin_vouchers_off', true, 'admin_pay_off', true);
end;
$function$;
revoke all on function public.admin_close_place(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_close_place(uuid, uuid, text) to service_role;
comment on function public.admin_close_place(uuid, uuid, text) is
  'MESITA-5579: Mesita closes a place. In one transaction: places.closed_at/closed_by/closed_note, and both of Mesita''s switches off on place_settings (admin_vouchers_off, admin_pay_off, with the admin_offers_* stamp), so no voucher sells and no bill opens there. Takes the wallet_purchase_cap lock, then the place row lock. Answers { ok, place_id, closed_at, closed_by, closed_note, admin_vouchers_off, admin_pay_off } or { ok: false, code: bad_request | note_required | not_found | already_closed }. No money moves. Called by admin-place-close. Service role only.';

-- ━━━ 2. The statement ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- In the place's currency and the given universe. owed_cents is the settled
-- part of wallet_place_outstanding: every ledger entry and every open gift.
-- in_flight_cents is the rest, the price and bonus of purchases still being
-- paid; it is not owed, and it is zero once those purchases settle or
-- expire, so owed_cents + in_flight_cents = outstanding_cents always, and
-- owed_cents = outstanding_cents when nothing is in flight. Each guest row is
-- the guest's ledger balance at the place plus the open gifts they sent (a
-- sent gift is theirs until claimed: they can take it back). A guest with a
-- zero balance has no row; a ledger row whose guest was deleted is one row
-- with a null consumer_id. The rows sum to owed_cents. Face value: no per-lot
-- cost is read. Readable before closing too (closed_at null).
create or replace function public.admin_place_closure_statement(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_place public.places%rowtype;
  v_currency text;
  v_outstanding bigint;
  v_owed bigint;
  v_guests jsonb;
begin
  if p_place_id is null or p_livemode is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_place from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_currency := lower(v_place.currency);

  v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);

  with held as (
    select e.consumer_id, e.amount_cents::bigint as ledger_cents, 0::bigint as gift_cents
      from public.wallet_entries e
     where e.place_id = p_place_id and e.currency = v_currency and e.livemode = p_livemode
    union all
    select g.sender_id, 0, g.amount_cents
      from public.wallet_gifts g
     where g.place_id = p_place_id and g.currency = v_currency and g.livemode = p_livemode
       and g.status = 'open'
  ), per_guest as (
    select consumer_id, sum(ledger_cents) as ledger_cents, sum(gift_cents) as gift_cents,
           sum(ledger_cents + gift_cents) as balance_cents
      from held
     group by consumer_id
  )
  select coalesce(sum(p.balance_cents), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'consumer_id', p.consumer_id,
           'first_name', c.first_name,
           'last_name', c.last_name,
           'code', c.code,
           'balance_cents', p.balance_cents,
           'ledger_cents', p.ledger_cents,
           'open_gift_cents', p.gift_cents)
           order by p.balance_cents desc, p.consumer_id) filter (where p.balance_cents <> 0), '[]'::jsonb)
    into v_owed, v_guests
    from per_guest p
    left join public.consumers c on c.id = p.consumer_id;

  return jsonb_build_object(
    'ok', true,
    'place_id', p_place_id,
    'place_name', v_place.name,
    'currency', v_currency,
    'livemode', p_livemode,
    'closed_at', v_place.closed_at,
    'closed_by', v_place.closed_by,
    'closed_note', v_place.closed_note,
    'owed_cents', v_owed,
    'in_flight_cents', v_outstanding - v_owed,
    'outstanding_cents', v_outstanding,
    'guests', v_guests);
end;
$function$;
revoke all on function public.admin_place_closure_statement(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_place_closure_statement(uuid, boolean) to service_role;
comment on function public.admin_place_closure_statement(uuid, boolean) is
  'MESITA-5579: what a place owes Mesita on closure, at face value, in its currency and the given universe: owed_cents (every wallet_entries row plus open wallet_gifts, the settled part of wallet_place_outstanding), in_flight_cents (purchases still being paid, not owed), outstanding_cents (wallet_place_outstanding; = owed + in flight), and guests[] (consumer_id, first_name, last_name, code, balance_cents, ledger_cents, open_gift_cents; an open gift is its sender''s), non-zero balances only, summing to owed_cents. Readable before closing. Called by admin-place-closure-statement-get. Service role only.';

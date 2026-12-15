-- MESITA-7097: a place that closes settles through one refund ticket, and a
-- guest can report a place closed.
--
-- The ticket is not a Stripe refund. Credit can be gifted, so whoever holds
-- it is often not whoever paid. The place transfers Mesita the face value of
-- the credit its guests still hold (bonus included); Mesita then transfers
-- each holder their part. Both transfers are made by hand, outside Mesita:
-- these functions record them and move no money.
--
--   place_refunds         one per closing place and livemode while it is live:
--       open (waiting for the place) -> funded (the place paid Mesita) ->
--       completed (every guest paid), or cancelled while still open.
--   place_refund_guests   each holder and what they are owed.
--   wallet_entries kind `closure`   opening takes each holder's credit off the
--       ledger, so nobody is paid and still holds credit; cancelling writes
--       the same entries back.
--   place_closed_reports  a guest's "Report as closed". It switches nothing
--       off: staff check, then close the place or dismiss the reports.
--
-- Also: admin_close_place hides the place (paused) and settles its reports; a
-- closed place cannot be made active; admin_reopen_place refuses while a
-- ticket is live; place_archive refuses while guests hold live-mode credit or
-- a ticket is live.

-- ━━━ 1. Tables ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table public.place_refunds (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete restrict,
  livemode boolean not null,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  owed_cents bigint not null check (owed_cents > 0),
  status text not null default 'open' check (status in ('open', 'funded', 'completed', 'cancelled')),
  opened_at timestamptz not null default now(),
  opened_by uuid not null,
  note text check (note is null or length(note) <= 500),
  funded_at timestamptz,
  funded_by uuid,
  funded_reference text check (funded_reference is null or length(funded_reference) between 1 and 200),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_note text check (cancelled_note is null or length(cancelled_note) between 1 and 500),
  constraint place_refunds_shape_chk check (
    (status in ('funded', 'completed')) = (funded_at is not null)
    and (funded_at is null) = (funded_reference is null)
    and (status = 'completed') = (completed_at is not null)
    and (status = 'cancelled') = (cancelled_at is not null)
    and (cancelled_at is null) = (cancelled_note is null))
);
create unique index place_refunds_live_idx on public.place_refunds (place_id, livemode) where status in ('open', 'funded');
create index place_refunds_place_idx on public.place_refunds (place_id);
comment on table public.place_refunds is
  'MESITA-7097: the refund ticket of a closed place: the place owes Mesita owed_cents (the face value of its guests'' unused credit) and Mesita pays each guest by transfer. open, funded, completed, cancelled. Records transfers made by hand. EF-only.';

create table public.place_refund_guests (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references public.place_refunds (id) on delete restrict,
  consumer_id uuid references public.consumers (id) on delete set null,
  amount_cents bigint not null check (amount_cents > 0),
  paid_at timestamptz,
  paid_by uuid,
  paid_reference text check (paid_reference is null or length(paid_reference) between 1 and 200),
  constraint place_refund_guests_paid_chk check ((paid_at is null) = (paid_reference is null)),
  unique (refund_id, consumer_id)
);
create index place_refund_guests_consumer_idx on public.place_refund_guests (consumer_id);
comment on table public.place_refund_guests is
  'MESITA-7097: one guest of a place''s refund ticket: the credit they held (gifted or bought) at face value, and the transfer that paid it. No bank detail is stored. EF-only.';

create table public.place_closed_reports (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  note text check (note is null or char_length(note) between 1 and 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text check (resolution in ('closed', 'still_open')),
  constraint place_closed_reports_resolved_chk check ((resolved_at is null) = (resolution is null))
);
create unique index place_closed_reports_waiting_idx on public.place_closed_reports (place_id, consumer_id) where resolved_at is null;
create index place_closed_reports_consumer_idx on public.place_closed_reports (consumer_id, created_at desc);
comment on table public.place_closed_reports is
  'MESITA-7097: a guest says a place closed. One waiting report per guest and place; staff resolve them all at once (closed or still_open). EF-only.';

alter table public.place_refunds enable row level security;
alter table public.place_refund_guests enable row level security;
alter table public.place_closed_reports enable row level security;
revoke all on table public.place_refunds, public.place_refund_guests, public.place_closed_reports from public, anon, authenticated;
grant all on table public.place_refunds, public.place_refund_guests, public.place_closed_reports to service_role;

-- ━━━ 2. The ledger kind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.wallet_entries
  add column place_refund_id uuid references public.place_refunds (id) on delete restrict;
create index wallet_entries_place_refund_idx on public.wallet_entries (place_refund_id) where place_refund_id is not null;
comment on column public.wallet_entries.place_refund_id is
  'MESITA-7097: the refund ticket a closure entry belongs to; null on every other kind.';

alter table public.wallet_entries drop constraint wallet_entries_kind_chk;
alter table public.wallet_entries add constraint wallet_entries_kind_chk
  check (kind = any (array['prepay', 'voucher', 'bonus', 'cashback', 'spend', 'reversal', 'refund', 'gift_out', 'gift_in', 'gift_back', 'closure']));
alter table public.wallet_entries drop constraint wallet_entries_kind_shape_chk;
alter table public.wallet_entries add constraint wallet_entries_kind_shape_chk check (
  (kind = 'closure') = (place_refund_id is not null)
  and case kind
    when 'prepay' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'voucher' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'bonus' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'cashback' then amount_cents > 0 and bill_id is not null and purchase_id is null and payment_id is null and gift_id is null
    when 'spend' then amount_cents < 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'reversal' then amount_cents < 0 and (purchase_id is not null or payment_id is not null) and gift_id is null
    when 'refund' then amount_cents > 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'gift_out' then amount_cents < 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_in' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_back' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'closure' then purchase_id is null and payment_id is null and gift_id is null and bill_id is null
    else false
  end);

-- ━━━ 3. Open ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function public.admin_place_refund_open(p_place_id uuid, p_livemode boolean, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_currency text;
  v_refund uuid;
  v_owed bigint;
  v_guests integer;
  r record;
begin
  if p_place_id is null or p_livemode is null or p_admin is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- One open at a time per place.
  perform pg_advisory_xact_lock(hashtextextended('place_refund:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_place.closed_at is null then return jsonb_build_object('ok', false, 'code', 'place_open'); end if;
  if exists (select 1 from public.place_refunds
              where place_id = p_place_id and livemode = p_livemode and status in ('open', 'funded')) then
    return jsonb_build_object('ok', false, 'code', 'already_open');
  end if;
  v_currency := lower(v_place.currency);

  -- Money still moving would change what is owed after the count.
  if exists (select 1 from public.wallet_purchases
              where place_id = p_place_id and livemode = p_livemode and status in ('opening', 'open')) then
    return jsonb_build_object('ok', false, 'code', 'purchase_in_flight');
  end if;
  if exists (select 1 from public.wallet_payments
              where place_id = p_place_id and livemode = p_livemode and status in ('opening', 'open')) then
    return jsonb_build_object('ok', false, 'code', 'bill_open');
  end if;
  if exists (select 1 from public.wallet_dispute_holds
              where place_id = p_place_id and livemode = p_livemode and status = 'held') then
    return jsonb_build_object('ok', false, 'code', 'dispute_open');
  end if;

  -- An unclaimed gift link is its sender's credit: it goes back to them.
  for r in select id, sender_id from public.wallet_gifts
            where place_id = p_place_id and currency = v_currency and livemode = p_livemode
              and status = 'open' and sender_id is not null
            order by id
  loop
    perform public.wallet_take_back_gift(r.id, r.sender_id);
  end loop;

  -- Every wallet with an entry here, then the place's ledger lock, in the
  -- order a ledger write takes them. Balances are read after both.
  for r in select distinct consumer_id from public.wallet_entries
            where place_id = p_place_id and currency = v_currency and livemode = p_livemode
            order by consumer_id
  loop
    perform public.wallet_lock(r.consumer_id, p_place_id);
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));

  select coalesce(sum(b.cents), 0), count(*)::integer into v_owed, v_guests
    from (select sum(amount_cents)::bigint as cents from public.wallet_entries
           where place_id = p_place_id and currency = v_currency and livemode = p_livemode
           group by consumer_id having sum(amount_cents) > 0) b;
  if v_owed = 0 then return jsonb_build_object('ok', false, 'code', 'nothing_owed'); end if;

  insert into public.place_refunds (place_id, livemode, currency, owed_cents, opened_by, note)
  values (p_place_id, p_livemode, v_currency, v_owed, p_admin, v_note)
  returning id into v_refund;

  insert into public.place_refund_guests (refund_id, consumer_id, amount_cents)
  select v_refund, consumer_id, sum(amount_cents)
    from public.wallet_entries
   where place_id = p_place_id and currency = v_currency and livemode = p_livemode
   group by consumer_id having sum(amount_cents) > 0;

  -- The credit leaves the ledger: what has landed now, and each part still
  -- pending on the date it lands, so no balance dips below zero meanwhile.
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode, available_at, place_refund_id)
  select x.consumer_id, p_place_id, 'closure', -x.cents, v_currency, p_livemode, x.lands_at, v_refund
    from (select e.consumer_id, greatest(e.available_at, now()) as lands_at, sum(e.amount_cents)::integer as cents
            from public.wallet_entries e
            join public.place_refund_guests g on g.refund_id = v_refund and g.consumer_id is not distinct from e.consumer_id
           where e.place_id = p_place_id and e.currency = v_currency and e.livemode = p_livemode
           group by 1, 2) x
   where x.cents <> 0;

  return jsonb_build_object('ok', true, 'refund_id', v_refund, 'owed_cents', v_owed, 'currency', v_currency, 'guests', v_guests);
end;
$function$;

-- ━━━ 4. Move: the place paid, a guest paid, cancel ━━━━━━━━━━━━━━━━━━━━━━━━━━

create function public.admin_place_refund_update(p_refund_id uuid, p_action text, p_admin uuid, p_guest_id uuid, p_text text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v public.place_refunds%rowtype;
  g public.place_refund_guests%rowtype;
  v_status text;
begin
  if p_refund_id is null or p_admin is null or p_action is null or p_action not in ('place_paid', 'guest_paid', 'cancel')
     or (p_action = 'guest_paid' and p_guest_id is null) then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_text is null or length(v_text) > case when p_action = 'cancel' then 500 else 200 end then
    return jsonb_build_object('ok', false, 'code', case when p_action = 'cancel' then 'note_required' else 'reference_required' end);
  end if;
  select * into v from public.place_refunds where id = p_refund_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  v_status := v.status;

  if p_action = 'place_paid' then
    if v.status <> 'open' then return jsonb_build_object('ok', false, 'code', 'not_open', 'status', v.status); end if;
    v_status := 'funded';
    update public.place_refunds
       set status = v_status, funded_at = now(), funded_by = p_admin, funded_reference = v_text
     where id = v.id;

  elsif p_action = 'guest_paid' then
    -- Mesita pays guests with the place's money, never before it arrives.
    if v.status <> 'funded' then return jsonb_build_object('ok', false, 'code', 'not_funded', 'status', v.status); end if;
    select * into g from public.place_refund_guests where id = p_guest_id and refund_id = v.id for update;
    if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
    if g.paid_at is not null then return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', v.status); end if;
    update public.place_refund_guests set paid_at = now(), paid_by = p_admin, paid_reference = v_text where id = g.id;
    if not exists (select 1 from public.place_refund_guests where refund_id = v.id and paid_at is null) then
      v_status := 'completed';
      update public.place_refunds set status = v_status, completed_at = now() where id = v.id;
    end if;

  else
    if v.status <> 'open' then return jsonb_build_object('ok', false, 'code', 'not_open', 'status', v.status); end if;
    v_status := 'cancelled';
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode, available_at, place_refund_id)
    select consumer_id, place_id, 'closure', -amount_cents, currency, livemode, available_at, v.id
      from public.wallet_entries where place_refund_id = v.id;
    update public.place_refunds
       set status = v_status, cancelled_at = now(), cancelled_by = p_admin, cancelled_note = v_text
     where id = v.id;
  end if;

  return jsonb_build_object('ok', true, 'refund_id', v.id, 'place_id', v.place_id, 'status', v_status);
end;
$function$;

-- ━━━ 5. What staff read ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function public.admin_closures(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  with held as (
    select h.place_id, h.currency, sum(h.cents)::bigint as cents
      from (select place_id, currency, amount_cents::bigint as cents from public.wallet_entries where livemode = p_livemode
            union all
            select place_id, currency, amount_cents from public.wallet_gifts where livemode = p_livemode and status = 'open') h
     group by 1, 2
  ),
  reports as (
    select r.place_id, count(*)::integer as n, min(r.created_at) as first_at,
           coalesce(jsonb_agg(r.note order by r.created_at desc) filter (where r.note is not null), '[]'::jsonb) as notes
      from public.place_closed_reports r where r.resolved_at is null group by 1
  ),
  seen as (
    select p.id, p.name, lower(p.currency) as currency, p.status::text as status, p.business_status, p.closed_at, p.closed_note,
           greatest(coalesce(h.cents, 0), 0) as owed_cents, coalesce(r.n, 0) as reports, r.first_at,
           coalesce(r.notes, '[]'::jsonb) as notes
      from public.places p
      left join held h on h.place_id = p.id and h.currency = lower(p.currency)
      left join reports r on r.place_id = p.id
     where p.status::text <> 'archived'
       and (p.closed_at is not null or r.place_id is not null
            or p.business_status in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY'))
  )
  select jsonb_build_object(
    'check', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', id, 'place_name', name, 'currency', currency, 'status', status, 'google', business_status,
        'owed_cents', owed_cents, 'reports', reports, 'first_report_at', first_at, 'notes', notes)
        order by reports desc, owed_cents desc, name, id) from seen where closed_at is null), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', s.id, 'place_name', s.name, 'currency', s.currency, 'closed_at', s.closed_at, 'closed_note', s.closed_note,
        'owed_cents', s.owed_cents,
        'refund_live', exists (select 1 from public.place_refunds f
                                where f.place_id = s.id and f.livemode = p_livemode and f.status in ('open', 'funded')))
        order by s.closed_at desc, s.id) from seen s where s.closed_at is not null), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'place_id', f.place_id, 'place_name', p.name, 'currency', f.currency, 'owed_cents', f.owed_cents,
        'status', f.status, 'opened_at', f.opened_at, 'note', f.note, 'funded_at', f.funded_at,
        'funded_reference', f.funded_reference, 'completed_at', f.completed_at, 'cancelled_at', f.cancelled_at,
        'cancelled_note', f.cancelled_note,
        'guests', (select coalesce(jsonb_agg(jsonb_build_object(
             'id', g.id, 'consumer_id', g.consumer_id, 'first_name', c.first_name, 'last_name', c.last_name,
             'code', c.code, 'phone', c.phone, 'amount_cents', g.amount_cents,
             'paid_at', g.paid_at, 'paid_reference', g.paid_reference)
             order by g.amount_cents desc, g.id), '[]'::jsonb)
             from public.place_refund_guests g left join public.consumers c on c.id = g.consumer_id
            where g.refund_id = f.id))
        order by (f.status in ('open', 'funded')) desc, f.opened_at desc, f.id)
        from public.place_refunds f join public.places p on p.id = f.place_id
       where f.livemode = p_livemode), '[]'::jsonb));
$function$;

revoke all on function public.admin_place_refund_open(uuid, boolean, uuid, text),
  public.admin_place_refund_update(uuid, text, uuid, uuid, text), public.admin_closures(boolean)
  from public, anon, authenticated;
grant execute on function public.admin_place_refund_open(uuid, boolean, uuid, text),
  public.admin_place_refund_update(uuid, text, uuid, uuid, text), public.admin_closures(boolean) to service_role;
comment on function public.admin_place_refund_open(uuid, boolean, uuid, text) is
  'MESITA-7097: opens a closed place''s refund ticket. Takes open gift links back to their senders, counts each guest''s whole ledger balance at the place (pending and bonus included), and takes it off the ledger as closure entries, in one transaction. Answers { ok, refund_id, owed_cents, currency, guests } or { ok: false, code: bad_request | not_found | place_open | already_open | purchase_in_flight | bill_open | dispute_open | nothing_owed }. No money moves. Service role only.';
comment on function public.admin_place_refund_update(uuid, text, uuid, uuid, text) is
  'MESITA-7097: moves a refund ticket. place_paid (open to funded, the transfer''s reference), guest_paid (one guest, funded only; the last one completes the ticket), cancel (open only, a note; writes the credit back). Answers { ok, refund_id, place_id, status } or { ok: false, code: bad_request | reference_required | note_required | not_found | not_open | not_funded | already_paid }. No money moves. Service role only.';
comment on function public.admin_closures(boolean) is
  'MESITA-7097: Admin > Credit Lines > Closures. check: open places guests reported closed or Google calls closed; closed: places Mesita closed, what they owe, and whether a refund ticket is live; refunds: the tickets with their guests. Read by admin-closures-list. Service role only.';

-- ━━━ 6. A closed place is hidden, and stays so ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function internal.closed_place_stays_hidden()
 returns trigger
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
begin
  if new.closed_at is not null and new.status::text = 'active' then
    new.status := 'paused';
  end if;
  return new;
end;
$function$;
revoke all on function internal.closed_place_stays_hidden() from public, anon, authenticated;
comment on function internal.closed_place_stays_hidden() is
  'MESITA-7097: a place Mesita closed (closed_at) is never active: closing pauses it, and no writer makes it active until admin_reopen_place.';
create trigger closed_place_stays_hidden
  before update of status, closed_at on public.places
  for each row execute function internal.closed_place_stays_hidden();

-- ━━━ 7. Close, reopen, delete ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_close_place(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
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

  -- MESITA-7097: closed_place_stays_hidden pauses it; the guests who said so
  -- are answered.
  update public.place_closed_reports
     set resolved_at = v_now, resolved_by = p_admin, resolution = 'closed'
   where place_id = p_place_id and resolved_at is null;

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

create or replace function public.admin_reopen_place(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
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

  -- MESITA-7097: the credit is off the ledger while a ticket is live.
  if exists (select 1 from public.place_refunds
              where place_id = p_place_id and status in ('open', 'funded')) then
    return jsonb_build_object('ok', false, 'code', 'refund_live', 'place_id', p_place_id);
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

create or replace function public.place_archive(p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_from text;
  v_now timestamptz := now();
  v_members integer;
  v_invites integer;
begin
  -- The same key as place_invite_accept and place_verification_approve.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select status::text into v_from from public.places where id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_from is distinct from 'archived' then
    -- MESITA-7097: guests are paid first. Test-mode credit is not owed.
    if exists (select 1 from public.place_refunds
                where place_id = p_place_id and livemode and status in ('open', 'funded')) then
      return jsonb_build_object('ok', false, 'code', 'refund_live');
    end if;
    if exists (select 1 from public.wallet_entries where place_id = p_place_id and livemode
                group by currency having sum(amount_cents) > 0)
       or exists (select 1 from public.wallet_gifts where place_id = p_place_id and livemode and status = 'open')
       or exists (select 1 from public.wallet_purchases
                   where place_id = p_place_id and livemode and status in ('opening', 'open')) then
      return jsonb_build_object('ok', false, 'code', 'credit_owed');
    end if;
    update public.places set status = 'archived' where id = p_place_id;
  end if;

  update public.place_members
     set revoked_at = v_now, revoked_by = 'place_archived', updated_at = v_now
   where place_id = p_place_id and revoked_at is null;
  get diagnostics v_members = row_count;

  update public.place_invites
     set revoked_at = v_now
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  get diagnostics v_invites = row_count;

  return jsonb_build_object(
    'ok', true,
    'from', v_from,
    'archived_now', v_from is distinct from 'archived',
    'members_revoked', v_members,
    'invites_revoked', v_invites
  );
end;
$function$;

comment on function public.admin_close_place(uuid, uuid, text) is
  'MESITA-5579: Mesita closes a place. In one transaction: places.closed_at/closed_by/closed_note, the place hidden (MESITA-7097: an active place becomes paused), its waiting closed reports resolved, and both of Mesita''s switches off on place_settings (admin_vouchers_off, admin_pay_off, with the admin_offers_* stamp), so no voucher sells and no bill opens there. Takes the wallet_purchase_cap lock, then the place row lock. Answers { ok, place_id, closed_at, closed_by, closed_note, admin_vouchers_off, admin_pay_off } or { ok: false, code: bad_request | note_required | not_found | already_closed }. No money moves. Called by admin-place-close. Service role only.';
comment on function public.admin_reopen_place(uuid, uuid, text) is
  'MESITA-5906: Mesita reopens a closed place: clears places.closed_at, closed_by and closed_note, under the locks admin_close_place takes. Refused while a refund ticket is live (MESITA-7097). The place stays paused and Mesita''s two switches stay as they are (off after a close); Admin turns each back on. Answers { ok, place_id, reopened_at, reopened_by, was_closed_at, note, admin_vouchers_off, admin_pay_off } or { ok: false, code: bad_request | note_required | not_found | not_closed | refund_live }. No money moves. Called by admin-place-reopen. Service role only.';
comment on function public.place_archive(uuid) is
  'MESITA-6617 Places: admin-place-delete''s archive. Under the place lock (hashtext(''place_verification:''||id), as place_invite_accept) sets places.status archived unless it already is, then revokes the live team rows (revoked_by place_archived) and the open invites at one timestamp. MESITA-7097: refused while guests hold live-mode credit there (credit_owed) or its refund ticket is live (refund_live). Answers {ok, from, archived_now, members_revoked, invites_revoked}, or {ok:false, code:not_found | credit_owed | refund_live}. Service role only.';

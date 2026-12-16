-- MESITA-7148 (Pato, 2026-12-16: "reports, not logs"): every report a person
-- sends Mesita is one row here, with a category, and waits until staff resolve
-- it on Admin > Reports.
--
--   place_closed                a guest says the place closed (was
--                               place_closed_reports, MESITA-7097)
--   credits_not_accepted        a place refused the guest's credits
--   person_reported             a guest reports someone on Social (was
--                               social_reports, MESITA-4942)
--   guest_reported_by_business  a place reports one of its guests
--   feedback                    a guest writes to Mesita
--
-- A report changes nothing by itself. One that has resolved_at is resolved;
-- the rest are open. Counts are read from the rows on every load, never stored.
--
-- place_closed_reports and social_reports: their rows are copied here and
-- nothing reads or writes them any more. They are dropped in a later migration,
-- once no running function names them (contract-drops).

-- ── 1. The table ────────────────────────────────────────────────────────────

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in
    ('place_closed', 'credits_not_accepted', 'person_reported', 'guest_reported_by_business', 'feedback')),
  -- Who sent it: a guest, or someone who works a place (a member, or staff).
  sender text not null check (sender in ('guest', 'business')),
  consumer_id uuid references public.consumers (id) on delete cascade,
  member_id uuid references auth.users (id) on delete set null,
  -- What it is about.
  place_id uuid references public.places (id) on delete cascade,
  reported_id uuid references public.consumers (id) on delete cascade,
  ticket_type text check (ticket_type in ('reservation', 'visit', 'voucher', 'gift', 'bid')),
  ticket_id uuid,
  reason text check (reason in ('harassment', 'spam', 'inappropriate', 'other')),
  note text check (char_length(note) between 1 and 1000),
  created_at timestamptz not null default now(),
  -- Staff's answer.
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text check (resolution in ('closed', 'still_open')),
  resolution_note text check (char_length(resolution_note) between 1 and 500),
  constraint reports_sender_chk check ((sender = 'guest') = (consumer_id is not null) and (sender = 'business' or member_id is null)),
  constraint reports_ticket_chk check ((ticket_type is null) = (ticket_id is null)),
  constraint reports_resolved_chk check (resolved_at is not null or (resolved_by is null and resolution is null and resolution_note is null)),
  -- closed | still_open answers a closed place and nothing else.
  constraint reports_resolution_chk check (resolution is null or category = 'place_closed'),
  constraint reports_about_chk check (case category
    when 'place_closed' then sender = 'guest' and place_id is not null
    when 'credits_not_accepted' then sender = 'guest' and place_id is not null
    when 'person_reported' then sender = 'guest' and reported_id is not null and reason is not null
    when 'guest_reported_by_business' then sender = 'business' and place_id is not null and reported_id is not null and note is not null
    when 'feedback' then note is not null
  end)
);

comment on table public.reports is
  'MESITA-7148: every report a guest or a place sends Mesita, one row per report, with its category; open until resolved_at. Read and resolved on Admin > Reports. EF-only.';

-- One open report per guest and place that closed; one per guest, person and
-- reason. A resolved one can be sent again.
create unique index reports_place_closed_open_idx on public.reports (place_id, consumer_id)
  where category = 'place_closed' and resolved_at is null;
create unique index reports_person_open_idx on public.reports (consumer_id, reported_id, reason)
  where category = 'person_reported' and resolved_at is null;
create index reports_recent_idx on public.reports (created_at desc, id desc);
create index reports_consumer_idx on public.reports (consumer_id, created_at desc);
create index reports_member_idx on public.reports (member_id, created_at desc);
create index reports_reported_idx on public.reports (reported_id);
create index reports_place_idx on public.reports (place_id);

alter table public.reports enable row level security;
revoke all on table public.reports from public, anon, authenticated;
grant all on table public.reports to service_role;

insert into public.reports (id, category, sender, consumer_id, place_id, created_at, resolved_at, resolved_by, resolution)
select id, 'place_closed', 'guest', consumer_id, place_id, created_at, answered_at, answered_by, resolution
  from public.place_closed_reports
on conflict do nothing;
insert into public.reports (id, category, sender, consumer_id, reported_id, reason, note, created_at)
select id, 'person_reported', 'guest', consumer_id, reported_id, reason, note, created_at
  from public.social_reports
on conflict do nothing;

comment on table public.place_closed_reports is
  'Retired by MESITA-7148: its rows are in public.reports (category place_closed). Nothing reads or writes it; dropped next.';
comment on table public.social_reports is
  'Retired by MESITA-7148: its rows are in public.reports (category person_reported). Nothing reads or writes it; dropped next.';

-- ── 2. A place names its guest by the key it sees ───────────────────────────

create function public.place_customer_id(p_place_id uuid, p_customer text)
 returns uuid
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select s.consumer_id
    from (select consumer_id from public.pay_bills where place_id = p_place_id
          union select consumer_id from public.wallet_payments where place_id = p_place_id
          union select consumer_id from public.wallet_purchases where place_id = p_place_id
          union select consumer_id from public.wallet_entries where place_id = p_place_id
          union select consumer_id from public.place_activity where place_id = p_place_id and kind = 'saved' and not quiet) s
   where s.consumer_id is not null and public.place_customer_key(p_place_id, s.consumer_id) = p_customer
   limit 1;
$function$;

revoke all on function public.place_customer_id(uuid, text) from public, anon, authenticated;
grant execute on function public.place_customer_id(uuid, text) to service_role;
comment on function public.place_customer_id(uuid, text) is
  'MESITA-7148: the guest behind the key a place sees on Customers (place_customer_key), among the people place_customers lists. Null when none. service_role only: the id never goes back to the place.';

-- ── 3. Admin > Reports reads ────────────────────────────────────────────────

create function public.admin_reports(p_category text default null, p_status text default 'open',
                                     p_before jsonb default null, p_limit integer default 50)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with found as (
    select r.*, row_number() over (order by r.created_at desc, r.id desc) as n
      from public.reports r
     where (p_category is null or r.category = p_category)
       and (r.resolved_at is null) = (p_status = 'open')
       and (p_before is null
            or (r.created_at, r.id) < ((p_before ->> 'created_at')::timestamptz, (p_before ->> 'id')::uuid))
     order by r.created_at desc, r.id desc
     limit p_limit + 1
  ),
  people as (
    select c.id, jsonb_build_object(
             'id', c.id,
             'name', coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')),
             'code', c.code, 'phone', c.phone, 'deleted', c.deleted_at is not null) as person
      from public.consumers c
     where c.id in (select consumer_id from found union select reported_id from found)
  )
  select jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(o.category, o.n), '{}'::jsonb)
                 from (select category, count(*)::integer as n from public.reports where resolved_at is null group by 1) o),
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'category', f.category, 'status', case when f.resolved_at is null then 'open' else 'resolved' end,
        'created_at', f.created_at, 'reason', f.reason, 'note', f.note,
        'sender', f.sender, 'guest', g.person, 'member_email', mu.email,
        'place', case when p.id is null then null else jsonb_build_object('id', p.id, 'name', p.name) end,
        'reported', rp.person, 'ticket_type', f.ticket_type, 'ticket_id', f.ticket_id,
        'resolved_at', f.resolved_at, 'resolved_by_email', ru.email,
        'resolution', f.resolution, 'resolution_note', f.resolution_note)
        order by f.n)
      from found f
      left join people g on g.id = f.consumer_id
      left join people rp on rp.id = f.reported_id
      left join public.places p on p.id = f.place_id
      left join auth.users mu on mu.id = f.member_id
      left join auth.users ru on ru.id = f.resolved_by
     where f.n <= p_limit), '[]'::jsonb),
    'next', (select jsonb_build_object('created_at', f.created_at, 'id', f.id)
               from found f where f.n = p_limit and exists (select 1 from found x where x.n = p_limit + 1)));
$function$;

revoke all on function public.admin_reports(text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.admin_reports(text, text, jsonb, integer) to service_role;
comment on function public.admin_reports(text, text, jsonb, integer) is
  'MESITA-7148: Admin > Reports: one page of reports, newest first, by category and status (open or resolved), and how many are open in each category, counted on every read. service_role only.';

-- ── 4. Closures reads and answers the closed reports here ───────────────────
-- Both bodies are main's own; only the table they name changed.

create or replace function public.admin_closures(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with held as (
    select h.place_id, h.currency, sum(h.cents)::bigint as cents
      from (select e.place_id, e.currency, e.amount_cents::bigint as cents from public.wallet_entries e
             join public.commerce_accounts a on a.id = e.commerce_account_id and a.status = 'open' where e.livemode = p_livemode
            union all
            select g.place_id, g.currency, g.amount_cents from public.wallet_gifts g
             join public.commerce_accounts a on a.id = g.commerce_account_id and a.status = 'open'
             where g.livemode = p_livemode and g.status = 'open') h
     group by 1, 2
  ),
  reports as (
    select r.place_id, count(*)::integer as n, min(r.created_at) as first_at
      from public.reports r where r.category = 'place_closed' and r.resolved_at is null group by 1
  ),
  seen as (
    select p.id, p.name, lower(p.currency) as currency, p.status::text as status, p.business_status, p.closed_at, p.closed_note,
           greatest(coalesce(h.cents, 0), 0) as owed_cents, coalesce(r.n, 0) as reports, r.first_at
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
        'owed_cents', owed_cents, 'reports', reports, 'first_report_at', first_at)
        order by reports desc, owed_cents desc, name, id) from seen where closed_at is null), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', s.id, 'place_name', s.name, 'currency', s.currency, 'closed_at', s.closed_at, 'closed_note', s.closed_note,
        'owed_cents', s.owed_cents)
        order by s.closed_at desc, s.id) from seen s where s.closed_at is not null), '[]'::jsonb));
$function$;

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
  update public.reports
     set resolved_at = v_now, resolved_by = p_admin, resolution = 'closed', resolution_note = v_note
   where place_id = p_place_id and category = 'place_closed' and resolved_at is null;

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

-- MESITA-7554 — no organizations (Pato, 2026-12-20: "vamos a quitar la
-- organización … solo vamos a tener places, y los places son owned a nivel
-- cuenta personal" · "el team de cada place se pone a nivel place").
--
-- Step one of two, the expand: everything a place did through its
-- organization it now does on its own.
--   1. place_handovers: a place being taken out (closing_at) or offered to
--      another person (move_to_email, move_at), one row while that lasts.
--      organization_places held it before; its pending rows are copied.
--      place_transfer_counts: how many offers an owner made in the last 24
--      hours (organizations.move_offers before), at most ten.
--   2. place_close, place_transfer and place_join_decide: Remove, Transfer
--      and a join request, keyed on the place and its owner.
--   3. A team is one place's again (reverses MESITA-7536): an invite seats
--      the person at its own place, as 20270201150000 had it, and
--      place_member_leave is back (MESITA-7537 dropped it).
--   4. The trigger on place_members no longer files a place into an
--      organization or copies a team onto it; it ends a handover when the
--      owner changes.
--   5. place_closing and place_is_held read place_handovers and the owner seat.
-- Step two (the contract, once the functions of this release are live) drops
-- organizations, organization_places and every organization_* function.
--
-- Rollback: drop the three functions, place_handovers and place_transfer_counts; re-create
--           place_invite_accept (20270207180000), place_closing and
--           place_is_held (20270206190000), the trigger function
--           place_members_organization (20270207110000) and its trigger;
--           drop place_member_leave.

-- 1. ------------------------------------------------------------------------
create table public.place_handovers (
  place_id      uuid primary key references public.places(id) on delete cascade,
  owner_id      uuid not null references public.consumers(id) on delete cascade,
  closing_at    timestamptz,
  move_to_email text check (move_to_email is null or (move_to_email = lower(btrim(move_to_email)) and char_length(move_to_email) <= 254)),
  move_at       timestamptz,
  created_at    timestamptz not null default now(),
  check ((move_to_email is null) = (move_at is null)),
  check (closing_at is not null or move_to_email is not null)
);
create index place_handovers_owner_idx on public.place_handovers (owner_id, move_at);
create index place_handovers_move_to_idx on public.place_handovers (move_to_email) where move_to_email is not null;
alter table public.place_handovers enable row level security;
revoke all on table public.place_handovers from public, anon, authenticated;
comment on table public.place_handovers is
  'MESITA-7554: a place its owner is taking out (closing_at: guests still hold credit there) or offering to another person by email (move_to_email, move_at). One row while that lasts; none otherwise. Edge-Function-only.';

insert into public.place_handovers (place_id, owner_id, closing_at, move_to_email, move_at)
select op.place_id, o.owner_id, op.closing_at, op.move_to_email, op.move_at
  from public.organization_places op
  join public.organizations o on o.id = op.organization_id
 where op.closing_at is not null or op.move_to_email is not null
on conflict (place_id) do nothing;

create table public.place_transfer_counts (
  owner_id uuid primary key references public.consumers(id) on delete cascade,
  since    timestamptz not null default now(),
  offers   integer not null default 0 check (offers >= 0)
);
alter table public.place_transfer_counts enable row level security;
revoke all on table public.place_transfer_counts from public, anon, authenticated;
comment on table public.place_transfer_counts is
  'MESITA-7554: the offers of a place an owner made since `since`; place_transfer refuses the eleventh in 24 hours. Edge-Function-only.';

-- 5. ------------------------------------------------------------------------
create or replace function internal.place_closing(p_place_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select exists (select 1 from public.place_handovers where place_id = p_place_id and closing_at is not null);
$function$;

-- A place someone owns: it leaves through Remove, never by its owner leaving.
create or replace function internal.place_is_held(p_place_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select internal.place_owner(p_place_id) is not null;
$function$;

-- 4. ------------------------------------------------------------------------
create or replace function internal.place_members_handover()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := case when tg_op = 'DELETE' then old.place_id else new.place_id end;
begin
  delete from public.place_handovers h
   where h.place_id = v_place and h.owner_id is distinct from internal.place_owner(v_place);
  return null;
end;
$function$;
revoke all on function internal.place_members_handover() from public, anon, authenticated;

drop trigger place_members_organization on public.place_members;
create trigger place_members_handover
  after insert or update or delete on public.place_members
  for each row execute function internal.place_members_handover();

-- 3. ------------------------------------------------------------------------
create or replace function public.place_invite_accept(p_email text, p_consumer_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_inv record;
  v_count integer := 0;
begin
  for v_inv in
    select i.id, i.place_id, i.role from public.place_invites i
      join public.places p on p.id = i.place_id
     where i.email = lower(btrim(p_email)) and i.accepted_at is null and i.revoked_at is null
       and i.created_at > now() - interval '14 days'
       and p.status is distinct from 'archived'
     order by i.place_id
  loop
    perform pg_advisory_xact_lock(hashtext('place_verification:' || v_inv.place_id::text));
    -- Archived while we waited for the lock: skip it, like any archived place.
    if exists (select 1 from public.places where id = v_inv.place_id and status = 'archived') then
      continue;
    end if;
    -- Already on the team (any role): the invite is spent, nothing changes.
    if not exists (
      select 1 from public.place_members
       where place_id = v_inv.place_id and consumer_id = p_consumer_id and revoked_at is null
    ) then
      insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
      values (v_inv.place_id, p_consumer_id, 'invite', 'infinity'::timestamptz, v_inv.role, 'Invited by the owner');
    end if;
    update public.place_invites set accepted_at = now(), accepted_by = p_consumer_id where id = v_inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- 'left' | 'take_out' (the owner: Remove the place instead) | 'not_found'.
create or replace function public.place_member_leave(p_place_id uuid, p_consumer_id uuid)
 returns text
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_role text;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select id, role into v_id, v_role
    from public.place_members
   where place_id = p_place_id and consumer_id = p_consumer_id and revoked_at is null;
  if v_id is null then
    return 'not_found';
  end if;
  if v_role = 'owner' then
    return 'take_out';
  end if;
  update public.place_members
     set revoked_at = now(), revoked_by = 'self', updated_at = now()
   where id = v_id;
  return 'left';
end;
$function$;
revoke all on function public.place_member_leave(uuid, uuid) from public, anon, authenticated;
grant execute on function public.place_member_leave(uuid, uuid) to service_role;

-- 2. ------------------------------------------------------------------------
-- Someone who proved they work at a place, let in (a role) or not (null) by
-- its owner or Mesita staff.
create or replace function public.place_join_decide(p_place_id uuid, p_request_id uuid, p_role text, p_actor uuid, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_consumer uuid;
begin
  if p_role is not null and p_role not in ('editor', 'viewer') then
    raise exception 'place_join_decide: unknown role (%)', p_role;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  update public.place_join_requests
     set status = case when p_role is null then 'declined' else 'accepted' end,
         role = p_role, decided_at = now(), decided_by = p_actor
   where id = p_request_id and place_id = p_place_id and status = 'waiting'
     and created_at > now() - interval '30 days'
  returning consumer_id into v_consumer;
  if v_consumer is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_role is not null then
    update public.place_members
       set role = p_role, expires_at = 'infinity'::timestamptz, updated_at = now()
     where place_id = p_place_id and consumer_id = v_consumer and role <> 'owner' and revoked_at is null;
    if not found and not exists (select 1 from public.place_members
                                  where place_id = p_place_id and consumer_id = v_consumer and revoked_at is null) then
      insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
      values (p_place_id, v_consumer, 'invite', 'infinity'::timestamptz, p_role, 'Let in by the owner');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'code', 'ok', 'consumer_id', v_consumer);
end;
$function$;
revoke all on function public.place_join_decide(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.place_join_decide(uuid, uuid, text, uuid, text) to service_role;

-- Remove: its owner (or Mesita staff for them) takes a place out. While guests
-- hold credit there or money moves, it is Closing; the same 'close' finishes
-- it once they spent it. 'cancel' keeps it.
create or replace function public.place_close(p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_state jsonb;
  v_owed bigint;
  v_currency text;
  r record;
begin
  if p_action is null or p_action not in ('close', 'cancel') or p_livemode is null then
    raise exception 'place_close: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if p_owner is null or internal.place_owner(p_place_id) is distinct from p_owner then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_action = 'cancel' then
    update public.place_handovers set closing_at = null where place_id = p_place_id and move_to_email is not null;
    delete from public.place_handovers where place_id = p_place_id and move_to_email is null;
    return jsonb_build_object('ok', true, 'code', 'open');
  end if;

  -- Bids, then the sale lock: the order commerce_account_terminate takes, so
  -- no sale lands between the amount read here and the close.
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  for r in
    select b.id from public.wallet_bids b
      join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
     where b.status = 'live' order by b.id
  loop
    if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
      delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
    else
      update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = r.id;
    end if;
  end loop;

  v_state := public.commerce_account_state(p_place_id, p_livemode);
  v_owed := case when coalesce(v_state ->> 'status', 'settled') = 'settled' then 0
                 else coalesce((v_state ->> 'owed_cents')::bigint, 0) end;
  v_currency := v_state ->> 'currency';
  -- The state reads the place's currency of today. Credit sold in another one
  -- is owed just the same (commerce_account_terminate: other_currency).
  if v_owed = 0 then
    select e.currency, sum(e.amount_cents) into v_currency, v_owed
      from public.wallet_entries e
     where e.commerce_account_id = internal.commerce_account_open_id(p_place_id) and e.livemode = p_livemode
     group by e.currency having sum(e.amount_cents) > 0
     order by e.currency limit 1;
    v_owed := coalesce(v_owed, 0);
    v_currency := coalesce(v_currency, v_state ->> 'currency');
  end if;
  if v_owed > 0 or v_state ->> 'in_flight' is not null
     or v_state ->> 'status' in ('payment_due', 'in_collection', 'clearing') then
    insert into public.place_handovers (place_id, owner_id, closing_at)
    values (p_place_id, p_owner, now())
    on conflict (place_id) do update
      set closing_at = coalesce(public.place_handovers.closing_at, now()), move_to_email = null, move_at = null;
    return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency);
  end if;

  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
  -- The trigger place_members_handover ends the place's handover with its owner.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$function$;
revoke all on function public.place_close(uuid, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.place_close(uuid, uuid, text, boolean, text) to service_role;

-- Transfer: its owner offers one place to another person by email; nothing
-- changes until they accept, from 24 hours after the offer, within 30 days.
-- Then the place is theirs: everyone who had a seat there loses it (a team is
-- the place's), open invites and requests end, and what guests held is kept
-- in place_owner_changes.
create or replace function public.place_transfer(p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text,
                                                 p_livemode boolean, p_owed_cents bigint, p_currency text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_email text := lower(btrim(p_email));
  v_owner uuid;
  v_to text;
  v_at timestamptz;
  v_closing timestamptz;
  v_seat uuid;
  v_credit jsonb;
  v_owed bigint;
  v_currency text;
  v_since timestamptz;
  v_offers integer;
  v_before uuid[];
  v_ended uuid[];
  v_last public.place_owner_changes;
begin
  if p_action is null or p_action not in ('offer', 'cancel', 'accept', 'decline') or p_livemode is null then
    raise exception 'place_transfer: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  v_owner := internal.place_owner(p_place_id);
  select h.move_to_email, h.move_at, h.closing_at into v_to, v_at, v_closing
    from public.place_handovers h where h.place_id = p_place_id and h.owner_id = v_owner;
  if v_owner is null or (p_action in ('offer', 'cancel') and v_owner <> p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_action = 'offer' then
    if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      return jsonb_build_object('ok', false, 'code', 'bad_email');
    end if;
    if exists (select 1 from auth.users u where u.id = v_owner and lower(u.email) = v_email) then
      return jsonb_build_object('ok', false, 'code', 'yourself');
    end if;
    if v_closing is not null then
      return jsonb_build_object('ok', false, 'code', 'closing');
    end if;
    v_credit := internal.place_guest_credit(p_place_id, p_livemode);
    if (v_credit ->> 'owed_cents')::bigint > 0 or v_credit ->> 'in_flight' is not null
       or coalesce(v_credit ->> 'status', '') in ('payment_due', 'in_collection', 'clearing') then
      return jsonb_build_object('ok', false, 'code', 'credit',
                                'owed_cents', (v_credit ->> 'owed_cents')::bigint, 'currency', v_credit ->> 'currency');
    end if;
    -- At most ten offers of one owner's places in 24 hours; two offers of
    -- one owner wait on each other here.
    insert into public.place_transfer_counts (owner_id) values (v_owner) on conflict (owner_id) do nothing;
    select since, offers into v_since, v_offers from public.place_transfer_counts where owner_id = v_owner for update;
    if v_since <= now() - interval '24 hours' then
      v_since := now();
      v_offers := 0;
    end if;
    if v_offers >= 10 then
      return jsonb_build_object('ok', false, 'code', 'too_many');
    end if;
    update public.place_transfer_counts set since = v_since, offers = v_offers + 1 where owner_id = v_owner;
    insert into public.place_handovers (place_id, owner_id, move_to_email, move_at)
    values (p_place_id, v_owner, v_email, now())
    on conflict (place_id) do update set owner_id = excluded.owner_id, move_to_email = excluded.move_to_email, move_at = excluded.move_at;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;
  if p_action = 'cancel' then
    delete from public.place_handovers where place_id = p_place_id and closing_at is null;
    return jsonb_build_object('ok', true, 'code', 'ok', 'to', v_to);
  end if;

  -- The answer did not arrive and they press Accept again: it is theirs.
  if p_action = 'accept' and p_actor = v_owner then
    select * into v_last from public.place_owner_changes
     where place_id = p_place_id order by created_at desc, id desc limit 1;
    if found and v_last.to_owner = p_actor and v_last.via = 'move' then
      return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', p_actor,
                                'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
    end if;
  end if;
  if v_to is null or v_to is distinct from v_email or p_actor = v_owner or v_closing is not null then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  if v_at <= now() - interval '30 days' then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if p_action = 'decline' then
    delete from public.place_handovers where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
  end if;

  if v_at > now() - interval '24 hours' then
    return jsonb_build_object('ok', false, 'code', 'too_soon', 'opens_at', v_at + interval '24 hours');
  end if;
  if not exists (select 1 from public.consumers where id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The sale lock: no credit is sold between the amount read here and the
  -- change of owner (place_close takes it the same way).
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  v_credit := internal.place_guest_credit(p_place_id, p_livemode);
  if v_credit ->> 'in_flight' is not null then
    return jsonb_build_object('ok', false, 'code', 'in_flight');
  end if;
  if (v_credit ->> 'account')::boolean then
    v_owed := (v_credit ->> 'owed_cents')::bigint;
    v_currency := v_credit ->> 'currency';
  end if;
  if p_owed_cents is not null
     and (coalesce(v_owed, 0) > p_owed_cents
          or (coalesce(v_owed, 0) > 0 and lower(coalesce(p_currency, '')) is distinct from v_currency)) then
    return jsonb_build_object('ok', false, 'code', 'changed', 'owed_cents', coalesce(v_owed, 0), 'currency', v_currency);
  end if;

  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
  select id into v_seat from public.place_members
   where place_id = p_place_id and consumer_id = p_actor and revoked_at is null;
  select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
   where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
     and m.consumer_id <> p_actor and m.consumer_id <> v_owner;
  -- The old owner first: a place has one owner seat (place_members_one_owner).
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null and consumer_id <> p_actor;
  if v_seat is not null then
    update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
     where id = v_seat;
  else
    insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
    values (p_place_id, p_actor, 'invite', 'infinity'::timestamptz, 'owner', 'Transferred by its owner');
  end if;
  v_ended := v_before;
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, p_actor, 'move', v_owed, case when v_owed is null then null else v_currency end, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', p_actor,
                            'owed_cents', v_owed, 'currency', case when v_owed is null then null else v_currency end,
                            'ended', to_jsonb(v_ended));
end;
$function$;
revoke all on function public.place_transfer(uuid, text, uuid, text, text, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.place_transfer(uuid, text, uuid, text, text, boolean, bigint, text) to service_role;

-- MESITA-7477 — a place that moves to another person leaves a record of the
-- guest credit that moved with it, and the move has a door that can refuse.
--
-- Pato, 2026-12-19, after the /autoplan review of organizations ("Take all
-- five"): d1 an owner cannot Move a place while guests hold credit there; d5
-- an offer can be accepted only 24 hours after it was made.
--
--   place_owner_changes     one row each time a place's owner changes by a
--                           move: who it left, who took it, and what its
--                           guests held then. Written by organization_place_move
--                           in the transaction that changes the owner.
--                           Append-only, EF-only.
--   organizations           move_offers_since, move_offers: how many offers
--                           this owner made in the running 24 hours (10 at most).
--   organization_place_move the 8-argument form. An offer is refused while
--                           guests hold credit (`credit`) and past 10 a day
--                           (`too_many`); accept is refused before 24 hours
--                           (`too_soon`), while a payment is on its way
--                           (`in_flight`) and when the credit rose or changed
--                           currency since the caller read it (`changed`); an
--                           offer over 30 days old answers `expired`; a
--                           repeat accept by the new owner answers ok.
--
-- The 5-argument form stays for the minutes the old Edge Function is still
-- deployed: cancel and decline pass through, offer and accept answer `retry`.
-- A later migration drops it (contract-drops, MESITA-5427).
--
-- Additive. Rollback: re-create organization_place_move(uuid, text, uuid,
--           text, text) as 20270207110000 left it; drop the 8-argument form,
--           internal.place_guest_credit, the two columns and the table (after
--           disabling its three triggers).

-- ── The record ─────────────────────────────────────────────────────────────

create table public.place_owner_changes (
  id uuid primary key default gen_random_uuid(),
  -- Plain on purpose, all four: the record outlives the place and the people.
  place_id uuid not null,
  from_owner uuid,
  to_owner uuid not null,
  via text not null check (via in ('move', 'staff')),
  -- What guests held at the place at that moment. Null: no Commerce account.
  owed_cents bigint check (owed_cents >= 0),
  currency text check (currency = lower(currency)),
  livemode boolean not null,
  actor_id uuid not null,
  created_at timestamptz not null default now()
);
create index place_owner_changes_place_idx on public.place_owner_changes (place_id, created_at);
comment on table public.place_owner_changes is
  'MESITA-7477: each time a place changed owner by a move (or by Mesita staff): who it left, who took it, and the guest credit it carried at that moment. Written inside the transaction that changes the owner. Append-only. EF-only.';

create or replace function internal.place_owner_changes_append_only()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  raise exception 'place_owner_changes is append-only' using errcode = 'check_violation';
end;
$function$;
revoke all on function internal.place_owner_changes_append_only() from public, anon, authenticated;

alter table public.place_owner_changes enable row level security;
revoke all on table public.place_owner_changes from public, anon, authenticated, service_role;
grant select on table public.place_owner_changes to service_role;
create trigger place_owner_changes_append_only before update on public.place_owner_changes
  for each row execute function internal.place_owner_changes_append_only();
create trigger place_owner_changes_refuse_delete before delete on public.place_owner_changes
  for each row execute function internal.signed_agreements_refuse_delete();
create trigger place_owner_changes_refuse_truncate before truncate on public.place_owner_changes
  for each statement execute function internal.signed_agreements_refuse_delete();

alter table public.organizations
  add column move_offers_since timestamptz,
  add column move_offers integer not null default 0 check (move_offers >= 0);
comment on column public.organizations.move_offers is
  'MESITA-7477: how many places this owner offered since move_offers_since. organization_place_move refuses the 11th in 24 hours, so Mesita''s domain is not a way to mail strangers.';

-- ── What guests hold at a place ────────────────────────────────────────────

-- The read organization_place_close makes: {account, owed_cents, currency,
-- in_flight, status}. `account` false: the place never had a Commerce account,
-- so nothing is or was owed.
create or replace function internal.place_guest_credit(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_state jsonb := public.commerce_account_state(p_place_id, p_livemode);
  v_owed bigint;
  v_currency text;
begin
  if not coalesce((v_state ->> 'ok')::boolean, false) then
    return jsonb_build_object('account', false, 'owed_cents', 0, 'currency', null, 'in_flight', null, 'status', null);
  end if;
  v_owed := case when coalesce(v_state ->> 'status', 'settled') = 'settled' then 0
                 else coalesce((v_state ->> 'owed_cents')::bigint, 0) end;
  v_currency := v_state ->> 'currency';
  -- The state reads the place's currency of today. Credit sold in another one
  -- is owed just the same.
  if v_owed = 0 then
    select e.currency, sum(e.amount_cents) into v_currency, v_owed
      from public.wallet_entries e
     where e.commerce_account_id = internal.commerce_account_open_id(p_place_id) and e.livemode = p_livemode
     group by e.currency having sum(e.amount_cents) > 0
     order by e.currency limit 1;
    v_owed := coalesce(v_owed, 0);
    v_currency := coalesce(v_currency, v_state ->> 'currency');
  end if;
  return jsonb_build_object('account', true, 'owed_cents', v_owed, 'currency', lower(v_currency),
                            'in_flight', v_state ->> 'in_flight', 'status', v_state ->> 'status');
end;
$function$;
revoke all on function internal.place_guest_credit(uuid, boolean) from public, anon, authenticated;

-- The same read for the Organization page: one row per place asked.
create or replace function public.place_guest_credit_batch(p_place_ids uuid[], p_livemode boolean)
 returns table (place_id uuid, owed_cents bigint, currency text, blocked boolean)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select p, (c ->> 'owed_cents')::bigint, c ->> 'currency',
         (c ->> 'owed_cents')::bigint > 0 or c ->> 'in_flight' is not null
           or coalesce(c ->> 'status', '') in ('payment_due', 'in_collection', 'clearing')
    from unnest(p_place_ids) p, lateral internal.place_guest_credit(p, p_livemode) c;
$function$;
revoke all on function public.place_guest_credit_batch(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.place_guest_credit_batch(uuid[], boolean) to service_role;
comment on function public.place_guest_credit_batch(uuid[], boolean) is
  'MESITA-7477: what guests hold at each place, and whether that blocks an offer to move it (credit owed, a payment on its way, or an ended account not yet settled). Service role only. Writes nothing.';

-- ── Moving a place to another person ───────────────────────────────────────

-- offer | cancel (the owner; p_email is who it is offered to) · accept |
-- decline (that person; p_email is the email they signed in with, read from
-- their session by the caller). p_owed_cents and p_currency are what the
-- acceptor was shown; null accepts at what is true now.
-- Answers {ok, code, ...}:
--   ok          offer, cancel, decline; accept adds from, to, owed_cents,
--               currency, ended (the people besides the old owner whose seats
--               ended) and `already` on a repeat
--   not_found · bad_email · yourself · closing · no_offer
--   credit      (offer) guests hold credit, or money is moving; owed_cents, currency
--   too_many    (offer) the owner's 11th in 24 hours
--   too_soon    (accept) under 24 hours old; opens_at
--   expired     (accept, decline) theirs, and over 30 days old
--   in_flight   (accept) a payment is on its way at the place
--   changed     (accept) more credit, or another currency, than they were
--               shown; owed_cents, currency
create or replace function public.organization_place_move(
  p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text,
  p_livemode boolean, p_owed_cents bigint, p_currency text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_email text := lower(btrim(p_email));
  v_organization uuid;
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
    raise exception 'organization_place_move: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select o.id, o.owner_id, op.move_to_email, op.move_at, op.closing_at, o.move_offers_since, o.move_offers
    into v_organization, v_owner, v_to, v_at, v_closing, v_since, v_offers
    from public.organization_places op
    join public.organizations o on o.id = op.organization_id
   where op.place_id = p_place_id;
  if not found or (p_action in ('offer', 'cancel') and v_owner <> p_actor) then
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
    -- Two offers of one owner's places wait on each other here.
    select move_offers_since, move_offers into v_since, v_offers
      from public.organizations where id = v_organization for update;
    if v_since is null or v_since <= now() - interval '24 hours' then
      v_since := now();
      v_offers := 0;
    end if;
    if v_offers >= 10 then
      return jsonb_build_object('ok', false, 'code', 'too_many');
    end if;
    update public.organizations set move_offers_since = v_since, move_offers = v_offers + 1 where id = v_organization;
    update public.organization_places set move_to_email = v_email, move_at = now() where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;
  if p_action = 'cancel' then
    update public.organization_places set move_to_email = null, move_at = null where place_id = p_place_id;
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
    update public.organization_places set move_to_email = null, move_at = null where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
  end if;

  if v_at > now() - interval '24 hours' then
    return jsonb_build_object('ok', false, 'code', 'too_soon', 'opens_at', v_at + interval '24 hours');
  end if;
  if internal.organization_ensure(p_actor) is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The sale lock: no credit is sold between the amount read here and the
  -- change of owner (organization_place_close takes it the same way).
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
  select coalesce(array_agg(m.consumer_id), '{}') into v_before from public.place_members m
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
    values (p_place_id, p_actor, 'invite', 'infinity'::timestamptz, 'owner', 'Moved from another organization');
  end if;
  -- The new owner's own team got seats here by the trigger
  -- place_members_organization: whoever is on both teams lost nothing.
  select coalesce(array_agg(x order by x), '{}') into v_ended from unnest(v_before) x
   where not exists (select 1 from public.place_members m
                      where m.place_id = p_place_id and m.consumer_id = x and m.revoked_at is null);
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, p_actor, 'move', v_owed, case when v_owed is null then null else v_currency end, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', p_actor,
                            'owed_cents', v_owed, 'currency', case when v_owed is null then null else v_currency end,
                            'ended', to_jsonb(v_ended));
end;
$function$;
revoke all on function public.organization_place_move(uuid, text, uuid, text, text, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.organization_place_move(uuid, text, uuid, text, text, boolean, bigint, text) to service_role;
comment on function public.organization_place_move(uuid, text, uuid, text, text, boolean, bigint, text) is
  'MESITA-7477: offers one place to another person by email, who may accept from 24 hours later; then it is theirs, everyone who had a seat there loses it, and place_owner_changes keeps the guest credit it carried. No offer while guests hold credit, and 10 offers a day per owner. Service role only.';

-- The door of the deploy before this one. It cannot say which Stripe mode it
-- reads, so it changes no owner and makes no offer; ending an offer is safe.
create or replace function public.organization_place_move(
  p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if p_action in ('cancel', 'decline') then
    return public.organization_place_move(p_place_id, p_action, p_actor, p_email, p_by, false, null::bigint, null::text);
  end if;
  return jsonb_build_object('ok', false, 'code', 'retry');
end;
$function$;
comment on function public.organization_place_move(uuid, text, uuid, text, text) is
  'MESITA-7477: superseded by the 8-argument form; kept until the Edge Function that called it is gone from the cloud. Service role only.';

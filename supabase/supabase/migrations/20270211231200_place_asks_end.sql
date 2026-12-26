-- MESITA-7842: one "end the pending asks" block for the three functions that
-- move or remove a place's owner.
--
-- public.place_transfer (accept), public.place_transfer_owner and
-- public.place_close each held the same two statements: revoke the place's
-- open invites, expire its waiting join requests. They now live once, in
-- internal.place_asks_end, and each caller performs it at the point where
-- the statements stood.
--
-- The three copies were compared statement by statement on the production
-- definitions (pg_get_functiondef, read-only, 2026-12-25): same tables, same
-- predicates, same values written (now() is the transaction's time in the
-- caller and in the helper), same order (invites, then requests). In each
-- caller the block runs after the place_verification advisory lock; in the
-- two transfers also after the wallet_purchase_cap lock, in place_close
-- after it too. None reads a row count or FOUND from them before the next
-- statement that sets it. Neither table has a trigger. So the block was
-- identical and nothing is parameterised.
--
-- What differs stays in the callers, untouched: place_transfer_owner reads
-- the owner just before the block, place_transfer long before it; the seat
-- statements that follow differ (see MESITA-7842's finding); place_close
-- then revokes every seat. place_archive and the revoke branch of
-- place_verification_decide revoke invites only: another rule, not called
-- here.
--
-- The helper takes no lock of its own: its callers hold it. It is security
-- invoker: every caller is security definer and owned by postgres, so the
-- statements run with the same rights as before, and nobody else can execute
-- it (schema internal is closed to anon and authenticated; execute is
-- revoked from public and service_role, leaving postgres like its siblings).
--
-- The three bodies below are the production definitions with that one
-- replacement only. Same signatures, so owner, grants (service_role only),
-- security definer and search_path are untouched.
--
-- Rollback: a follow-up migration re-creates the three functions with the
-- two statements inline (the bodies of 20270211231100 for
-- place_transfer_owner, and production's before this file for the other
-- two), then `drop function if exists internal.place_asks_end(uuid)`.

create or replace function internal.place_asks_end(p_place_id uuid)
 returns void
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
end;
$function$;

revoke all on function internal.place_asks_end(uuid) from public, anon, authenticated, service_role;

comment on function internal.place_asks_end(uuid) is
  'Ends a place''s pending asks: revokes its open invites and expires its waiting join requests. Called by place_transfer, place_transfer_owner and place_close, which hold the place_verification lock.';

CREATE OR REPLACE FUNCTION public.place_transfer(p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text, p_livemode boolean, p_owed_cents bigint, p_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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

  perform internal.place_asks_end(p_place_id);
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

CREATE OR REPLACE FUNCTION public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid, p_actor uuid, p_by text, p_livemode boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_owner uuid;
  v_to uuid;
  v_role text;
  v_credit jsonb;
  v_owed bigint;
  v_currency text;
  v_before uuid[];
  v_ended uuid[];
  v_last public.place_owner_changes;
begin
  if p_actor is null or p_livemode is null then
    raise exception 'place_transfer_owner: bad call';
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select consumer_id, role into v_to, v_role from public.place_members
   where id = p_to_manager_id and place_id = p_place_id and revoked_at is null and expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;
  -- The answer did not arrive and staff press it again.
  if v_role = 'owner' then
    select * into v_last from public.place_owner_changes
     where place_id = p_place_id order by created_at desc, id desc limit 1;
    if found and v_last.to_owner = v_to and v_last.via = 'staff' then
      return jsonb_build_object('ok', true, 'code', 'ok', 'already', true, 'from', v_last.from_owner, 'to', v_to,
                                'owed_cents', v_last.owed_cents, 'currency', v_last.currency, 'ended', '[]'::jsonb);
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;

  -- The sale lock, as a move takes it: no credit is sold
  -- between the amount read here and the change of owner.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  v_credit := internal.place_guest_credit(p_place_id, p_livemode);
  if v_credit ->> 'in_flight' is not null then
    return jsonb_build_object('ok', false, 'code', 'in_flight');
  end if;
  if (v_credit ->> 'account')::boolean then
    v_owed := (v_credit ->> 'owed_cents')::bigint;
    v_currency := v_credit ->> 'currency';
  end if;

  v_owner := internal.place_owner(p_place_id);
  perform internal.place_asks_end(p_place_id);
  select coalesce(array_agg(m.consumer_id order by m.consumer_id), '{}') into v_before from public.place_members m
   where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
     and m.consumer_id <> v_to and m.consumer_id is distinct from v_owner;
  -- The old owner first: a place has one owner seat (place_members_one_owner).
  -- A pending offer and a Closing go with the old row.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null and id <> p_to_manager_id;
  update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
   where id = p_to_manager_id;
  v_ended := v_before;
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, v_to, 'staff', v_owed, v_currency, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', v_to,
                            'owed_cents', v_owed, 'currency', v_currency, 'ended', to_jsonb(v_ended));
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_close(p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_state jsonb;
  v_owed bigint;
  v_currency text;
  v_status text;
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
  -- Null for a place that never had a Commerce account.
  v_status := v_state ->> 'status';
  v_owed := case when coalesce(v_status, 'settled') = 'settled' then 0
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
  -- Commerce first (MESITA-7658): the place stays while its Commerce account
  -- is open and signed, owes, has money in flight, or ended and is not settled.
  if v_owed > 0 or v_state ->> 'in_flight' is not null
     or v_status in ('payment_due', 'in_collection', 'clearing')
     or (v_status = 'open' and coalesce((v_state ->> 'signed')::boolean, false)) then
    insert into public.place_handovers (place_id, owner_id, closing_at)
    values (p_place_id, p_owner, now())
    on conflict (place_id) do update
      set closing_at = coalesce(public.place_handovers.closing_at, now()), move_to_email = null, move_at = null;
    return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency,
                              'commerce', coalesce(v_status, 'open'));
  end if;

  perform internal.place_asks_end(p_place_id);
  -- The trigger place_members_handover ends the place's handover with its owner.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$function$;

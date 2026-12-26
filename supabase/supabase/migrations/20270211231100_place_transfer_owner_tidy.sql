-- MESITA-7839: place_transfer_owner and place_archive say what is true on main.
--
-- Both bodies are the production definitions (pg_get_functiondef, read-only,
-- 2026-12-25) with these edits only. Same signatures, so owner, grants
-- (service_role only), security definer and search_path are untouched.
--
-- place_transfer_owner:
--   * two comments described a trigger that filed the place with its new
--     owner and seated the new owner's team (place_members_organization,
--     dropped by 20270207200200). They go. "A pending offer and a Closing go
--     with the old row" stays: the trigger place_members_handover deletes the
--     place_handovers row.
--   * v_ended was recomputed from v_before, keeping whoever had no live seat
--     after the update, sorted. It cannot differ from v_before sorted, so
--     v_before is aggregated in that order and v_ended := v_before.
--     Proof: v_before holds no v_to (m.consumer_id <> v_to; consumer_id is
--     not null). The update revokes every live seat of the place except
--     p_to_manager_id, whose consumer is v_to. So someone in v_before keeps a
--     live seat only if a trigger inserts or un-revokes one in between. On
--     production no trigger does: place_members has place_members_handover
--     (deletes place_handovers), place_members_owner_changed (updates
--     place_payment_accounts and loyalty_cards_contracts, whose own triggers
--     write place_payment_accounts_other and place_settings) and
--     place_members_set_updated_at; no rule on these tables; the only
--     functions that insert into place_members are place_verification_grant,
--     place_invite_accept, place_join_decide and place_transfer, none a
--     trigger function and none called by one; no function sets revoked_at
--     back to null. place_members_one_per_guest keeps v_before free of
--     duplicates, and uuid order is the same in both aggregates.
--     The returned JSON is identical for every input.
--
-- place_archive: one comment named place_verification_approve (dropped by
--   MESITA-7823); the lock is shared with internal.place_verification_grant.
--
-- Lock: create or replace function writes pg_proc only; no table lock.
--
-- Rollback: a follow-up migration runs create or replace for both functions
-- with the bodies they had before this one: in place_transfer_owner the plain
-- array_agg into v_before and the NOT EXISTS select into v_ended, in
-- place_archive the old comment line. Nothing else changed.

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
  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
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

CREATE OR REPLACE FUNCTION public.place_archive(p_place_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_from text;
  v_now timestamptz := now();
  v_members integer;
  v_invites integer;
begin
  -- The same key as place_invite_accept and internal.place_verification_grant.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select status::text into v_from from public.places where id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_from is distinct from 'archived' then
    -- MESITA-7097: guests' credit keeps the place. Test-mode credit does not.
    if exists (select 1 from public.wallet_entries where place_id = p_place_id and livemode
                group by commerce_account_id, currency having sum(amount_cents) > 0)
       or exists (select 1 from public.wallet_gifts where place_id = p_place_id and livemode and status = 'open')
       or exists (select 1 from public.wallet_purchases
                   where place_id = p_place_id and livemode and status in ('opening', 'open'))
       -- MESITA-7123: every account counts here, and one terminated but not
       -- settled still owes Mesita.
       or exists (select 1 from public.commerce_accounts
                   where place_id = p_place_id and livemode and status in ('payment_due', 'in_collection', 'clearing')) then
      return jsonb_build_object('ok', false, 'code', 'credit_owed');
    end if;
    -- MESITA-7124: a place that ever signed a Commerce account is a party to a
    -- contract with Mesita and its guests: hidden, never deleted, paid or not.
    if exists (select 1 from public.loyalty_cards_contracts where place_id = p_place_id) then
      return jsonb_build_object('ok', false, 'code', 'credit_account_signed');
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

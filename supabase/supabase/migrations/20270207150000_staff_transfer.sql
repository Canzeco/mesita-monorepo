-- MESITA-7480 — when Mesita staff change a place's owner, it ends the way a
-- move does: the old owner and the old team lose their seats, and
-- place_owner_changes keeps the guest credit the place carried.
--
-- Pato, 2026-12-19, after the /autoplan review of organizations ("Take all
-- five"): d2 a staff transfer ends the old owner's and the old team's seats,
-- like Move; d1 an owner cannot move a place while guests hold credit there,
-- so staff are who can: a place with credit owed, or one that is Closing, is
-- allowed here.
--
--   place_transfer_owner  the 5-argument form. Answers {ok, code, ...}:
--     ok             from, to, owed_cents, currency, ended (the people besides
--                    the old owner whose seats ended), and `already` when that
--                    person is the owner by the last staff transfer
--     not_an_editor  not a live editor or viewer of this place
--     in_flight      a payment is on its way at the place
--
-- The 2-argument form stays for the minutes the old Edge Function is still
-- deployed and answers `retry`. A later migration drops it (contract-drops,
-- MESITA-5427).
--
-- Additive. Rollback: re-create place_transfer_owner(uuid, uuid) as
--           20270201150000 left it and drop the 5-argument form.

create or replace function public.place_transfer_owner(
  p_place_id uuid, p_to_manager_id uuid, p_actor uuid, p_by text, p_livemode boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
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

  -- The sale lock, as organization_place_move takes it: no credit is sold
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
  select coalesce(array_agg(m.consumer_id), '{}') into v_before from public.place_members m
   where m.place_id = p_place_id and m.revoked_at is null and m.expires_at > now()
     and m.consumer_id <> v_to and m.consumer_id is distinct from v_owner;
  -- The old owner first: a place has one owner seat (place_members_one_owner).
  -- The trigger place_members_organization takes the place out of their
  -- organization with it, and a pending offer and a Closing go with that row.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null and id <> p_to_manager_id;
  update public.place_members set role = 'owner', expires_at = 'infinity'::timestamptz, updated_at = now()
   where id = p_to_manager_id;
  -- The new owner's own team got seats here by the same trigger: whoever is on
  -- both teams lost nothing.
  select coalesce(array_agg(x order by x), '{}') into v_ended from unnest(v_before) x
   where not exists (select 1 from public.place_members m
                      where m.place_id = p_place_id and m.consumer_id = x and m.revoked_at is null);
  insert into public.place_owner_changes (place_id, from_owner, to_owner, via, owed_cents, currency, livemode, actor_id)
  values (p_place_id, v_owner, v_to, 'staff', v_owed, v_currency, p_livemode, p_actor);
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner, 'to', v_to,
                            'owed_cents', v_owed, 'currency', v_currency, 'ended', to_jsonb(v_ended));
end;
$function$;
revoke all on function public.place_transfer_owner(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.place_transfer_owner(uuid, uuid, uuid, text, boolean) to service_role;
comment on function public.place_transfer_owner(uuid, uuid, uuid, text, boolean) is
  'MESITA-7480: Mesita staff make a member of a place''s team its owner, at once. Everyone else with a seat there loses it, and place_owner_changes keeps the guest credit it carried. Service role only.';

-- The door of the deploy before this one. It cannot say who acts or in which
-- Stripe mode, so it changes no owner.
create or replace function public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid)
 returns jsonb
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object('ok', false, 'code', 'retry');
$function$;
comment on function public.place_transfer_owner(uuid, uuid) is
  'MESITA-7480: superseded by the 5-argument form; kept until the Edge Function that called it is gone from the cloud. Service role only.';

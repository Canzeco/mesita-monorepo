-- MESITA-7469 — every person has one organization, made by itself, and it is
-- never handed over or deleted. What moves is a place.
--
-- Pato, 2026-12-19: "Patricio Canseco Organization, like the name of the
-- manager" and "you cannot transfer your personal org". This reverses two
-- rules of MESITA-7443 and MESITA-7447: an organization was never created by
-- itself, and it changed hands whole.
--
--   organizations         one per owner (unique). Made the first time the
--                         person opens Mesita Business or gets an owner seat,
--                         named "<their name> Organization". handover_to,
--                         handover_at and logo_url go: it shows initials.
--   organization_places   every place with an owner is in that owner's
--                         organization, always. move_to_email / move_at: the
--                         person the owner offered the place to, live 30 days.
--
-- place_members stays the only table a guard reads. Nothing here moves money:
-- a place that changes owner stops selling credit by the triggers of
-- MESITA-7108 until the new owner confirms Stripe and signs.
--
-- Rollback: re-create organization_save, organization_handover,
--           organization_delete, internal.organization_owner_move, the trigger
--           organization_places_end_offer, internal.place_members_organization
--           and organization_member_set as 20270206130000 and 20270206190000
--           left them; add handover_to, handover_at and logo_url back; drop the move
--           columns, organization_place_move, organization_ensure and the
--           unique index (organizations_owner_idx comes back plain).

-- ── What goes ──────────────────────────────────────────────────────────────

drop trigger organization_places_end_offer on public.organization_places;
drop function internal.organization_places_end_offer();
drop function public.organization_handover(uuid, text, uuid, uuid);
drop function internal.organization_owner_move(uuid, uuid[], uuid);
drop function public.organization_delete(uuid, uuid);
drop function public.organization_save(uuid, uuid, text, uuid[], jsonb, text);

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- No offer left to end when a person leaves the team.
      ('public.organization_member_set(uuid, uuid, text, text)'::regprocedure,
       E'  if p_role is null then\n    update public.organizations set handover_to = null, handover_at = null, updated_at = now()\n     where id = p_organization_id and handover_to = p_consumer_id;\n  end if;\n',
       ''),
      -- A place being taken out is not on offer to anyone.
      ('public.organization_place_close(uuid, uuid, uuid, text, boolean, text)'::regprocedure,
       'set closing_at = coalesce(closing_at, now()) where place_id = p_place_id;',
       'set closing_at = coalesce(closing_at, now()), move_to_email = null, move_at = null where place_id = p_place_id;')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7469: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

drop index public.organizations_handover_to_idx;
alter table public.organizations drop column handover_to, drop column handover_at, drop column logo_url;

-- ── One organization per person ────────────────────────────────────────────

-- A person with several keeps the oldest, which takes the places of the rest.
update public.organization_places op
   set organization_id = k.id
  from public.organizations o,
       lateral (select x.id from public.organizations x
                 where x.owner_id = o.owner_id order by x.created_at, x.id limit 1) k
 where o.id = op.organization_id and k.id <> o.id;
delete from public.organizations o
 where exists (select 1 from public.organizations x
                where x.owner_id = o.owner_id and (x.created_at, x.id) < (o.created_at, o.id));

drop index public.organizations_owner_idx;
create unique index organizations_owner_key on public.organizations (owner_id);
comment on table public.organizations is
  'MESITA-7469: one per person, made by itself and named after them; it holds the places they own. Never handed over or deleted. No money and no access of its own (place_members is the only door). EF-only.';

alter table public.organization_places
  add column move_to_email text check (move_to_email = lower(btrim(move_to_email)) and move_to_email like '%_@_%'),
  add column move_at timestamptz,
  add constraint organization_places_move check ((move_to_email is null) = (move_at is null));
create index organization_places_move_idx on public.organization_places (move_to_email) where move_to_email is not null;
comment on column public.organization_places.move_to_email is
  'MESITA-7469: the person the owner offered this place to, by the email they sign in with. Nothing changes until they accept (organization_place_move); an offer ends 30 days after move_at.';
comment on table public.organization_places is
  'MESITA-7469: every place with an owner, in that owner''s organization (trigger place_members_organization). EF-only; written by that trigger.';

-- The person's organization, made now if they have none. Null: no such person.
create or replace function internal.organization_ensure(p_owner uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_name text;
  v_spanish boolean;
begin
  select id into v_id from public.organizations where owner_id = p_owner;
  if v_id is not null then
    return v_id;
  end if;
  select nullif(btrim(coalesce(c.full_name, concat_ws(' ', c.first_name, c.last_name))), ''), coalesce(c.locale ilike 'es%', false)
    into v_name, v_spanish
    from public.consumers c where c.id = p_owner;
  if not found then
    return null;
  end if;
  if v_name is null then
    select nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')), '') into v_name
      from auth.users u where u.id = p_owner;
  end if;
  v_name := case
    when v_name is null and v_spanish then 'Mi organización'
    when v_name is null then 'My Organization'
    when v_spanish then 'Organización de ' || btrim(left(v_name, 64))
    else btrim(left(v_name, 67)) || ' Organization'
  end;
  insert into public.organizations (name, owner_id) values (v_name, p_owner)
  on conflict (owner_id) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.organizations where owner_id = p_owner;
  end if;
  return v_id;
end;
$function$;
revoke all on function internal.organization_ensure(uuid) from public, anon, authenticated;

create or replace function public.organization_ensure(p_owner uuid)
 returns uuid
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select internal.organization_ensure(p_owner);
$function$;
revoke all on function public.organization_ensure(uuid) from public, anon, authenticated;
grant execute on function public.organization_ensure(uuid) to service_role;
comment on function public.organization_ensure(uuid) is
  'MESITA-7469: the person''s one organization, made now and named after them if they have none. Service role only.';

-- ── A place is always in its owner's organization ──────────────────────────

-- However a place gets an owner (a first proof, a transfer, a move), it is
-- filed in that owner's organization and their team gets the same role there
-- as on the other places. A place with no owner is in none.
create or replace function internal.place_members_organization()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := case when tg_op = 'DELETE' then old.place_id else new.place_id end;
  v_owner uuid := internal.place_owner(v_place);
  v_organization uuid;
begin
  delete from public.organization_places op
   using public.organizations o
   where op.place_id = v_place and o.id = op.organization_id and o.owner_id is distinct from v_owner;

  if tg_op = 'DELETE' or v_owner is null or new.role <> 'owner' or new.revoked_at is not null
     or exists (select 1 from public.organization_places where place_id = v_place) then
    return null;
  end if;
  v_organization := internal.organization_ensure(v_owner);
  if v_organization is null then
    return null;
  end if;
  insert into public.organization_places (place_id, organization_id)
  values (v_place, v_organization) on conflict (place_id) do nothing;
  -- A seat this adds starts with its phone notifications off, as in
  -- organization_seats_write: the person did not ask to hear about this place.
  insert into public.place_members (place_id, consumer_id, method, expires_at, role, note, notify)
  select v_place, t.consumer_id, 'invite', 'infinity'::timestamptz,
         case when t.edits then 'editor' else 'viewer' end, 'Added with the organization',
         '{"new_bid": false, "voucher_sold": false, "table_request": false, "payout": false}'::jsonb
    from (select m.consumer_id, bool_or(m.role = 'editor') as edits
            from public.place_members m
            join public.organization_places op on op.place_id = m.place_id
           where op.organization_id = v_organization and m.place_id <> v_place and m.role <> 'owner'
             and m.revoked_at is null and m.expires_at > now()
           group by m.consumer_id) t
   where not exists (select 1 from public.place_members x
                      where x.place_id = v_place and x.consumer_id = t.consumer_id and x.revoked_at is null);
  return null;
end;
$function$;

-- Every place that has an owner today goes into that owner's organization.
do $fill$
declare
  r record;
  v_organization uuid;
begin
  for r in
    select m.place_id, m.consumer_id from public.place_members m
     where m.role = 'owner' and m.revoked_at is null
       and not exists (select 1 from public.organization_places op where op.place_id = m.place_id)
     order by m.place_id
  loop
    v_organization := internal.organization_ensure(r.consumer_id);
    if v_organization is not null then
      insert into public.organization_places (place_id, organization_id)
      values (r.place_id, v_organization) on conflict (place_id) do nothing;
    end if;
  end loop;
end
$fill$;

-- ── Moving a place to another person ───────────────────────────────────────

-- offer | cancel (the owner; p_email is who it is offered to) · accept |
-- decline (that person; p_email is the email they signed in with, which the
-- caller read from their session). Accepting makes them the owner, so the
-- trigger above files the place in their organization and their team gets it.
-- Everyone who had a seat there loses it, and open invites and requests end.
-- Answers {ok, code, from}: ok | not_found | bad_email | yourself | closing |
-- no_offer. `from` is the owner the place left.
create or replace function public.organization_place_move(
  p_place_id uuid, p_action text, p_actor uuid, p_email text, p_by text)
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
begin
  if p_action is null or p_action not in ('offer', 'cancel', 'accept', 'decline') then
    raise exception 'organization_place_move: unknown action (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select o.owner_id, op.move_to_email, op.move_at, op.closing_at into v_owner, v_to, v_at, v_closing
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
    update public.organization_places set move_to_email = v_email, move_at = now() where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;
  if p_action = 'cancel' then
    update public.organization_places set move_to_email = null, move_at = null where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok');
  end if;

  if v_to is null or v_to is distinct from v_email or v_at <= now() - interval '30 days'
     or p_actor = v_owner or v_closing is not null then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  if p_action = 'decline' then
    update public.organization_places set move_to_email = null, move_at = null where place_id = p_place_id;
    return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
  end if;

  if internal.organization_ensure(p_actor) is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
  select id into v_seat from public.place_members
   where place_id = p_place_id and consumer_id = p_actor and revoked_at is null;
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
  return jsonb_build_object('ok', true, 'code', 'ok', 'from', v_owner);
end;
$function$;
revoke all on function public.organization_place_move(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.organization_place_move(uuid, text, uuid, text, text) to service_role;
comment on function public.organization_place_move(uuid, text, uuid, text, text) is
  'MESITA-7469: offers one place to another person by email, who must accept; then it is theirs, in their organization, and everyone who had a seat there loses it. Service role only.';

do $$
begin
  if exists (select 1 from public.organizations group by owner_id having count(*) > 1)
     or exists (select 1 from public.place_members m
                 where m.role = 'owner' and m.revoked_at is null
                   and exists (select 1 from public.consumers c where c.id = m.consumer_id)
                   and not exists (select 1 from public.organization_places op where op.place_id = m.place_id)) then
    raise exception 'MESITA-7469: an owner has several organizations, or an owned place is in none';
  end if;
end $$;

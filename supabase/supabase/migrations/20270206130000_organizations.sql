-- MESITA-7443 — organizations: one name and one team over several places.
--
-- Pato, 2026-12-18: "each profile has own commerce account. own onboarding,
-- own everything. org is just a layer to hold multiple places". This reverses
-- half of MESITA-1892 ("nothing sits above a place") on purpose. What stays
-- from it: an organization holds no money (no contract, Stripe account,
-- balance limit or debt), and it is not a second way in. place_members is
-- still the only table a guard reads, so a person opens a place only with a
-- seat on that place.
--
--   organizations         a name and its one owner.
--   organization_places   which places it holds; a place is in one at most.
--
-- There is no members table: an organization's team IS the live seats on its
-- places, so the two can never disagree. organization_member_set writes the
-- same seat on every place.
--
-- Invariant, kept by one trigger on place_members: a place is in an
-- organization only while the organization's owner holds the place's owner
-- seat. However a place changes hands (a transfer, a staff decision, an owner
-- who leaves, a deleted place), it leaves the organization.
--
-- Additive. No organization is created here and no seat is written, so this
-- migration gives nobody access to anything.
--
-- Rollback: drop the trigger, the three functions and the two tables.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  owner_id uuid not null references public.consumers (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organizations_owner_idx on public.organizations (owner_id);
comment on table public.organizations is
  'MESITA-7443: the business that holds several places: a name and its one owner. No money and no access of its own (place_members is the only door). EF-only; written by organization_save.';

create table public.organization_places (
  place_id uuid primary key references public.places (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index organization_places_organization_idx on public.organization_places (organization_id);
comment on table public.organization_places is
  'MESITA-7443: the places an organization holds. A place is in one at most, and only while the organization''s owner holds its owner seat (trigger place_members_organization). EF-only; written by organization_save and that trigger.';

alter table public.organizations enable row level security;
alter table public.organization_places enable row level security;
revoke all on table public.organizations, public.organization_places from public, anon, authenticated;
grant all on table public.organizations, public.organization_places to service_role;

-- ── A place that changes hands leaves; a lone owner's new place joins ──────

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
  -- An owner with one organization and nobody else anywhere in it has nothing
  -- to decide: the place joins. With a team, the owner is asked first
  -- (organization_save), because the team would gain the place.
  if (select count(*) from public.organizations where owner_id = v_owner) <> 1 then
    return null;
  end if;
  select id into v_organization from public.organizations where owner_id = v_owner;
  if not exists (
    select 1 from public.place_members m
     where m.revoked_at is null and m.consumer_id <> v_owner
       and (m.place_id = v_place
            or m.place_id in (select place_id from public.organization_places where organization_id = v_organization))
  ) then
    insert into public.organization_places (place_id, organization_id)
    values (v_place, v_organization) on conflict (place_id) do nothing;
  end if;
  return null;
end;
$function$;
revoke all on function internal.place_members_organization() from public, anon, authenticated;
create trigger place_members_organization
  after insert or delete or update of role, revoked_at, consumer_id, place_id on public.place_members
  for each row execute function internal.place_members_organization();

-- ── One person, the same role on every place of the organization ──────────

-- p_role null removes the person from every place. The owner's seat is never
-- touched. A seat this adds starts with its phone notifications off: the
-- person did not ask to hear about that place. The caller holds the place locks.
create or replace function internal.organization_seats_write(
  p_organization_id uuid, p_consumer_id uuid, p_role text, p_by text)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if p_role is null then
    update public.place_members
       set revoked_at = now(), revoked_by = p_by, updated_at = now()
     where consumer_id = p_consumer_id and role <> 'owner' and revoked_at is null
       and place_id in (select place_id from public.organization_places where organization_id = p_organization_id);
    return;
  end if;
  update public.place_members
     set role = p_role, expires_at = 'infinity'::timestamptz, updated_at = now()
   where consumer_id = p_consumer_id and role <> 'owner' and revoked_at is null
     and (role <> p_role or expires_at <> 'infinity'::timestamptz)
     and place_id in (select place_id from public.organization_places where organization_id = p_organization_id);
  insert into public.place_members (place_id, consumer_id, method, expires_at, role, note, notify)
  select op.place_id, p_consumer_id, 'invite', 'infinity'::timestamptz, p_role, 'Added with the organization',
         '{"new_bid": false, "voucher_sold": false, "table_request": false, "payout": false}'::jsonb
    from public.organization_places op
   where op.organization_id = p_organization_id
     and not exists (select 1 from public.place_members m
                      where m.place_id = op.place_id and m.consumer_id = p_consumer_id and m.revoked_at is null);
end;
$function$;
revoke all on function internal.organization_seats_write(uuid, uuid, text, text) from public, anon, authenticated;

-- Answers {ok, code}: ok | not_found (no such organization, or the person has
-- no seat in it) | cannot_change_owner | changed (a place joined or left
-- meanwhile: read again).
create or replace function public.organization_member_set(
  p_organization_id uuid, p_consumer_id uuid, p_role text, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[];
  v_owner uuid;
begin
  if p_role is not null and p_role not in ('editor', 'viewer') then
    raise exception 'organization_member_set: unknown role (%)', p_role;
  end if;
  select coalesce(array_agg(place_id order by place_id), '{}') into v_places
    from public.organization_places where organization_id = p_organization_id;
  -- The places first, in one order, then the organization: the order every
  -- writer here takes, and the place lock every seat function takes.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p::text)) from unnest(v_places) p;
  select owner_id into v_owner from public.organizations where id = p_organization_id for update;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_consumer_id = v_owner then
    return jsonb_build_object('ok', false, 'code', 'cannot_change_owner');
  end if;
  if v_places is distinct from (select coalesce(array_agg(place_id order by place_id), '{}')
                                  from public.organization_places where organization_id = p_organization_id) then
    return jsonb_build_object('ok', false, 'code', 'changed');
  end if;
  if not exists (select 1 from public.place_members
                  where consumer_id = p_consumer_id and place_id = any (v_places)
                    and revoked_at is null and expires_at > now()) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform internal.organization_seats_write(p_organization_id, p_consumer_id, p_role, p_by);
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;
revoke all on function public.organization_member_set(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.organization_member_set(uuid, uuid, text, text) to service_role;
comment on function public.organization_member_set(uuid, uuid, text, text) is
  'MESITA-7443: one person''s role on every place of an organization, or (null) off all of them, in one transaction. Service role only.';

-- ── Name it, and put places in it ──────────────────────────────────────────

-- Creates the organization (p_organization_id null) or renames it, and adds
-- p_place_ids, which p_owner must own and which are in no organization yet.
-- p_people is the team the owner confirmed: [{consumer_id, role}], role
-- 'editor' | 'viewer' | null (remove). While places are added it must name
-- exactly the people who hold a seat on any of the places now, so nobody gains
-- a place the owner did not see. Answers {ok, code, organization_id}:
--   bad_name | not_found | not_yours | taken | too_many | changed
create or replace function public.organization_save(
  p_owner uuid, p_organization_id uuid, p_name text, p_place_ids uuid[], p_people jsonb, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid := p_organization_id;
  v_name text := btrim(p_name);
  v_new uuid[];
  v_held uuid[];
  v_now uuid[];
  v_sent uuid[];
  r record;
begin
  if v_name is null or char_length(v_name) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'code', 'bad_name');
  end if;
  select coalesce(array_agg(distinct p), '{}') into v_new from unnest(coalesce(p_place_ids, '{}')) p where p is not null;
  select coalesce(array_agg(place_id order by place_id), '{}') into v_held
    from public.organization_places where organization_id = p_organization_id;
  -- unnest of a sorted array, so two calls never take the place locks crosswise.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p::text))
     from (select distinct x as p from unnest(v_new || v_held) x order by 1) s;

  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('organization_owner:' || p_owner::text));
    if (select count(*) from public.organizations where owner_id = p_owner) >= 50 then
      return jsonb_build_object('ok', false, 'code', 'too_many');
    end if;
  else
    perform 1 from public.organizations where id = v_id and owner_id = p_owner for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if v_held is distinct from (select coalesce(array_agg(place_id order by place_id), '{}')
                                  from public.organization_places where organization_id = v_id) then
      return jsonb_build_object('ok', false, 'code', 'changed');
    end if;
  end if;

  if exists (select 1 from unnest(v_new) p where internal.place_owner(p) is distinct from p_owner) then
    return jsonb_build_object('ok', false, 'code', 'not_yours');
  end if;
  if exists (select 1 from public.organization_places where place_id = any (v_new)) then
    return jsonb_build_object('ok', false, 'code', 'taken');
  end if;

  if cardinality(v_new) > 0 then
    select coalesce(array_agg(distinct consumer_id order by consumer_id), '{}') into v_now
      from public.place_members
     where place_id = any (v_new || v_held) and consumer_id <> p_owner
       and revoked_at is null and expires_at > now();
    select coalesce(array_agg(distinct (x ->> 'consumer_id')::uuid order by (x ->> 'consumer_id')::uuid), '{}') into v_sent
      from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) x;
    if v_now is distinct from v_sent then
      return jsonb_build_object('ok', false, 'code', 'changed');
    end if;
  end if;

  if v_id is null then
    insert into public.organizations (name, owner_id) values (v_name, p_owner) returning id into v_id;
  else
    update public.organizations set name = v_name, updated_at = now() where id = v_id;
  end if;
  if cardinality(v_new) > 0 then
    insert into public.organization_places (place_id, organization_id) select p, v_id from unnest(v_new) p;
    for r in select (x ->> 'consumer_id')::uuid as consumer_id, x ->> 'role' as role
               from jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) x loop
      if r.role is not null and r.role not in ('editor', 'viewer') then
        raise exception 'organization_save: unknown role (%)', r.role;
      end if;
      perform internal.organization_seats_write(v_id, r.consumer_id, r.role, p_by);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'code', 'ok', 'organization_id', v_id);
end;
$function$;
revoke all on function public.organization_save(uuid, uuid, text, uuid[], jsonb, text) from public, anon, authenticated;
grant execute on function public.organization_save(uuid, uuid, text, uuid[], jsonb, text) to service_role;
comment on function public.organization_save(uuid, uuid, text, uuid[], jsonb, text) is
  'MESITA-7443: names or renames an organization and puts the owner''s places in it, with the team the owner confirmed, in one transaction. Service role only.';

do $$
begin
  if exists (select 1 from public.organizations) or exists (select 1 from public.organization_places) then
    raise exception 'MESITA-7443: this migration must create no organization';
  end if;
end $$;

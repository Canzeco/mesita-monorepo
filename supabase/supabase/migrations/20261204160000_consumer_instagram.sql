-- MESITA-5507 (backend refactor 7a): a guest's Instagram leaves `consumers`
-- for its own 1:1 table. No row = no Instagram.
--
-- Expand + switch: this creates and fills `consumer_instagram`, moves the
-- reset trigger onto it and points every SQL reader at it. The nine columns
-- stay on `consumers` for the deploy window (Edge Functions deploy a few
-- minutes after this runs), and a window trigger copies any write that still
-- lands there. The next PR drops the columns and the window trigger
-- (contract-drops, MESITA-5427).
--
-- The three row helpers keep their `consumers` argument, so their callers
-- (place_activity_feed, _history_by, _people, place_recent_likers,
-- place_views_log) are unchanged; they look the row up by id.

create table public.consumer_instagram (
  consumer_id uuid primary key references public.consumers(id) on delete cascade,
  instagram_handle text
    constraint consumer_instagram_handle_check check (instagram_handle ~ '^[a-z0-9._]{1,30}$'),
  instagram_handle_shown boolean,
  instagram_followers_count integer
    constraint consumer_instagram_followers_count_check
      check (instagram_followers_count is null or instagram_followers_count >= 0),
  instagram_followers_emulated integer
    constraint consumer_instagram_followers_emulated_check
      check (instagram_followers_emulated >= 0 and instagram_followers_emulated <= 100000000),
  instagram_verified_at timestamptz,
  instagram_proved_at timestamptz,
  instagram_synced_at timestamptz,
  use_instagram_photo boolean not null default false,
  instagram_photo_asked_at timestamptz,
  constraint consumer_instagram_handle_verified_check
    check (instagram_handle is null or instagram_verified_at is not null)
);

comment on table public.consumer_instagram is
  'A guest''s Instagram, 1:1 with consumers (MESITA-5507). No row = no Instagram. Edge Functions only.';

create index consumer_instagram_handle_idx
  on public.consumer_instagram (instagram_handle) where instagram_handle is not null;

-- EF-only: RLS on, no policy, nothing granted to the client roles.
alter table public.consumer_instagram enable row level security;
revoke all on public.consumer_instagram from anon, authenticated;

insert into public.consumer_instagram (
  consumer_id, instagram_handle, instagram_handle_shown, instagram_followers_count,
  instagram_followers_emulated, instagram_verified_at, instagram_proved_at,
  instagram_synced_at, use_instagram_photo, instagram_photo_asked_at
)
select id, instagram_handle, instagram_handle_shown, instagram_followers_count,
       instagram_followers_emulated, instagram_verified_at, instagram_proved_at,
       instagram_synced_at, use_instagram_photo, instagram_photo_asked_at
  from public.consumers
 where instagram_handle is not null
    or instagram_handle_shown is not null
    or instagram_followers_count is not null
    or instagram_followers_emulated is not null
    or instagram_verified_at is not null
    or instagram_proved_at is not null
    or instagram_synced_at is not null
    or use_instagram_photo
    or instagram_photo_asked_at is not null;

-- ─── the reset trigger moves ────────────────────────────────────────

drop trigger if exists consumers_instagram_reset on public.consumers;
drop function if exists public.consumers_instagram_reset();

create function public.consumer_instagram_reset()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' and new.instagram_handle is distinct from old.instagram_handle then
    new.instagram_proved_at := null;
    -- MESITA-5233: a yes to copy the photo belongs to one account.
    new.use_instagram_photo := false;
    delete from public.consumer_instagram_claims where consumer_id = new.consumer_id;
  end if;
  if new.instagram_handle is not null
     and new.instagram_handle_shown is true
     and new.instagram_proved_at is null
     and (tg_op = 'INSERT'
          or new.instagram_handle is distinct from old.instagram_handle
          or old.instagram_handle_shown is distinct from true)
     and exists (
       select 1
         from public.consumer_instagram o
         join public.consumers oc on oc.id = o.consumer_id
        where o.instagram_handle = new.instagram_handle
          and o.instagram_proved_at is not null
          and oc.deleted_at is null
          and o.consumer_id <> new.consumer_id
     ) then
    raise exception 'handle_proved_elsewhere';
  end if;
  return new;
end;
$function$;

create trigger consumer_instagram_reset
  before insert or update of instagram_handle, instagram_handle_shown on public.consumer_instagram
  for each row execute function public.consumer_instagram_reset();

-- ─── the deploy window: old code still writes consumers ────────────

create function public.consumers_instagram_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- MESITA-5507: dropped with the nine consumers columns in the next PR.
  insert into public.consumer_instagram as ci (
    consumer_id, instagram_handle, instagram_handle_shown, instagram_followers_count,
    instagram_followers_emulated, instagram_verified_at, instagram_proved_at,
    instagram_synced_at, use_instagram_photo, instagram_photo_asked_at
  ) values (
    new.id, new.instagram_handle, new.instagram_handle_shown, new.instagram_followers_count,
    new.instagram_followers_emulated, new.instagram_verified_at, new.instagram_proved_at,
    new.instagram_synced_at, new.use_instagram_photo, new.instagram_photo_asked_at
  )
  on conflict (consumer_id) do update set
    instagram_handle = excluded.instagram_handle,
    instagram_handle_shown = excluded.instagram_handle_shown,
    instagram_followers_count = excluded.instagram_followers_count,
    instagram_followers_emulated = excluded.instagram_followers_emulated,
    instagram_verified_at = excluded.instagram_verified_at,
    instagram_proved_at = excluded.instagram_proved_at,
    instagram_synced_at = excluded.instagram_synced_at,
    use_instagram_photo = excluded.use_instagram_photo,
    instagram_photo_asked_at = excluded.instagram_photo_asked_at;
  return null;
end;
$function$;

create trigger consumers_instagram_window
  after update of instagram_handle, instagram_handle_shown, instagram_followers_count,
    instagram_followers_emulated, instagram_verified_at, instagram_proved_at,
    instagram_synced_at, use_instagram_photo, instagram_photo_asked_at
  on public.consumers
  for each row
  when (
    (old.instagram_handle, old.instagram_handle_shown, old.instagram_followers_count,
     old.instagram_followers_emulated, old.instagram_verified_at, old.instagram_proved_at,
     old.instagram_synced_at, old.use_instagram_photo, old.instagram_photo_asked_at)
    is distinct from
    (new.instagram_handle, new.instagram_handle_shown, new.instagram_followers_count,
     new.instagram_followers_emulated, new.instagram_verified_at, new.instagram_proved_at,
     new.instagram_synced_at, new.use_instagram_photo, new.instagram_photo_asked_at)
  )
  execute function public.consumers_instagram_window();

create trigger consumers_instagram_window_insert
  after insert on public.consumers
  for each row
  when (
    new.instagram_handle is not null or new.instagram_handle_shown is not null
    or new.instagram_followers_count is not null or new.instagram_followers_emulated is not null
    or new.instagram_verified_at is not null or new.instagram_proved_at is not null
    or new.instagram_synced_at is not null or new.use_instagram_photo
    or new.instagram_photo_asked_at is not null
  )
  execute function public.consumers_instagram_window();

revoke all on function public.consumer_instagram_reset() from public, anon, authenticated;
revoke all on function public.consumers_instagram_window() from public, anon, authenticated;

-- ─── the writers ────────────────────────────────────────────────────

create or replace function public.consumer_instagram_prove(
  p_code text, p_handle text, p_followers integer default null::integer, p_private boolean default null::boolean
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_consumer uuid;
  v_claim public.consumer_instagram_claims;
begin
  -- MESITA-5455: p_followers and p_private stay in the signature and are
  -- not read.
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
  if not found then
    return 'unknown';
  end if;
  -- The guest row first, as a handle change takes them.
  perform 1 from public.consumers where id = v_consumer for update;
  select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
  if not found then
    return 'unknown';
  end if;
  if v_claim.created_at < now() - interval '15 minutes' then
    return 'expired';
  end if;
  if v_claim.handle <> p_handle then
    update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
    return 'wrong_account';
  end if;

  -- Whoever else saved this handle loses it, and with it the yes to copy
  -- its photo and any copy already made (MESITA-5233).
  update public.consumers c
     set avatar_url = null
    from public.consumer_instagram o
   where o.consumer_id = c.id
     and o.instagram_handle = p_handle
     and o.consumer_id <> v_consumer
     and c.avatar_url ilike '%/consumer-avatars/' || c.id::text || '/instagram-%';
  update public.consumer_instagram
     set instagram_handle = null,
         instagram_verified_at = null,
         instagram_handle_shown = null,
         instagram_followers_count = null,
         instagram_synced_at = null,
         use_instagram_photo = false
   where instagram_handle = p_handle
     and consumer_id <> v_consumer;

  update public.consumer_instagram i
     set instagram_proved_at = now()
    from public.consumers c
   where i.consumer_id = v_consumer
     and c.id = i.consumer_id
     and i.instagram_handle = p_handle
     and c.deleted_at is null;
  if not found then
    return 'unknown';
  end if;
  delete from public.consumer_instagram_claims where code = p_code;
  return 'verified';
end;
$function$;

create or replace function public.consumer_instagram_set_handle(
  p_consumer_id uuid, p_handle text, p_show boolean default null::boolean
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_old text;
  v_show boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  perform 1 from public.consumers where id = p_consumer_id and deleted_at is null for update;
  if not found then
    raise exception 'consumer_not_found';
  end if;
  select instagram_handle, instagram_handle_shown into v_old, v_show
    from public.consumer_instagram
   where consumer_id = p_consumer_id
   for update;
  v_show := coalesce(p_show, case when v_old = p_handle then v_show end, false);
  -- Its owner verified it on another account: saved, but never shown as theirs.
  if v_old is distinct from p_handle and exists (
    select 1
      from public.consumer_instagram o
      join public.consumers oc on oc.id = o.consumer_id
     where o.instagram_handle = p_handle
       and o.instagram_proved_at is not null
       and oc.deleted_at is null
       and o.consumer_id <> p_consumer_id
  ) then
    v_show := false;
  end if;

  if v_old is distinct from p_handle then
    insert into public.consumer_instagram as ci (
      consumer_id, instagram_handle, instagram_handle_shown, instagram_verified_at
    ) values (p_consumer_id, p_handle, v_show, now())
    on conflict (consumer_id) do update set
      instagram_handle = excluded.instagram_handle,
      instagram_handle_shown = excluded.instagram_handle_shown,
      instagram_verified_at = excluded.instagram_verified_at,
      instagram_followers_count = null,
      instagram_synced_at = null;
  else
    update public.consumer_instagram set instagram_handle_shown = v_show where consumer_id = p_consumer_id;
  end if;
  return v_show;
end;
$function$;

-- ─── the readers ────────────────────────────────────────────────────

create or replace function public.consumer_social_level(c consumers)
returns text
language sql
stable
as $function$
  select case
           when c.is_test_guest
             or c.social_private
             or c.birth_year is null
             or extract(year from now() at time zone 'utc')::integer - c.birth_year < 19
             then 'private'
           when exists (
             select 1 from public.consumer_instagram i
              where i.consumer_id = c.id
                and i.instagram_handle is not null
                and i.instagram_verified_at is not null
                and i.instagram_handle_shown is true
           )
             then 'instagram'
           else 'public'
         end
$function$;

create or replace function public.place_activity_visible(c consumers)
returns boolean
language sql
stable
as $function$
  select c.deleted_at is null
     and exists (
       select 1 from public.consumer_instagram i
        where i.consumer_id = c.id
          and i.instagram_handle is not null
          and i.instagram_verified_at is not null
     )
$function$;

create or replace function public.place_shown_handle(c consumers)
returns text
language sql
stable
as $function$
  select case
           when public.place_activity_visible(c)
            and public.consumer_social_level(c) = 'instagram'
             then (select i.instagram_handle from public.consumer_instagram i where i.consumer_id = c.id)
         end
$function$;

create or replace function public.place_guest_face(p_consumer_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select case when c.id is null then null else jsonb_build_object(
           'avatar_url', c.avatar_url,
           'instagram', i.instagram_handle is not null
                        and i.instagram_verified_at is not null) end
    from (select 1) one
    left join public.consumers c on c.id = p_consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
$function$;

create or replace function public.place_activity_feed(
  p_limit integer default 200, p_before timestamp with time zone default null::timestamp with time zone, p_place_id uuid default null::uuid
)
returns table(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, lat double precision, lng double precision, birth_year integer, sex text)
language sql
stable security definer
set search_path to 'public'
as $function$
  with lim as (select least(greatest(p_limit, 1), 500) as n),
  ev as (
    (select e.consumer_id, e.place_id, 'viewed'::text as kind, e.created_at,
            null::double precision as lat, null::double precision as lng
       from public.place_events e
       join public.consumers c on c.id = e.consumer_id
      where e.kind = 'viewed'
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null or e.created_at < p_before)
        and (p_place_id is null or e.place_id = p_place_id)
      order by e.created_at desc
      limit (select n from lim))
    union all
    (select a.consumer_id, a.place_id, a.kind, a.created_at, a.lat, a.lng
       from public.place_activity a
       join public.consumers c on c.id = a.consumer_id
      where a.kind <> 'viewed'
        and not a.quiet
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null or a.created_at < p_before)
        and (p_place_id is null or a.place_id = p_place_id)
      order by a.created_at desc
      limit (select n from lim))
  )
  select ev.consumer_id, ev.place_id, ev.kind, ev.created_at,
         c.first_name,
         case when v.named then c.avatar_url end,
         public.place_shown_handle(c),
         case when v.named then i.instagram_followers_count end,
         c.plan,
         not v.named,
         v.named,
         ev.lat,
         ev.lng,
         c.birth_year::integer,
         c.sex::text
    from ev
    join public.consumers c on c.id = ev.consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
    cross join lateral (
      select public.consumer_social_level(c) = 'instagram' as named
    ) v
   order by ev.created_at desc
   limit (select n from lim)
$function$;

create or replace function public.place_activity_history_by(
  p_place_id uuid, p_kind text, p_at timestamp with time zone, p_limit integer default 200
)
returns table(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text)
language sql
stable security definer
set search_path to 'public'
as $function$
  with hit as (
    -- The member behind one feed row: any of their views (place_events) or a
    -- like (place_activity) at that place and time.
    select e.consumer_id
      from public.place_events e
     where p_kind = 'viewed'
       and e.kind = 'viewed'
       and e.place_id = p_place_id
       and e.created_at = p_at
    union all
    select a.consumer_id
      from public.place_activity a
     where p_kind <> 'viewed'
       and a.kind = p_kind
       and a.place_id = p_place_id
       and a.created_at = p_at
       and not a.quiet
  ),
  who as (
    select c.id, c.first_name, c.avatar_url, c.plan, c.birth_year, c.sex,
           i.instagram_handle, i.instagram_followers_count,
           public.consumer_social_level(c) as social_level
      from hit
      join public.consumers c on c.id = hit.consumer_id
      left join public.consumer_instagram i on i.consumer_id = c.id
     where c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     limit 1
  ),
  hist as (
    select e.consumer_id, e.place_id, 'viewed'::text as kind, e.created_at
      from public.place_events e
      join who on who.id = e.consumer_id
     where e.kind = 'viewed'
    union all
    select a.consumer_id, a.place_id, a.kind, a.created_at
      from public.place_activity a
      join who on who.id = a.consumer_id
     where a.kind = 'saved'
       and not a.quiet
  )
  select r.consumer_id, r.place_id, r.kind, r.created_at,
         who.first_name,
         case when v.named then who.avatar_url end,
         case when v.named then who.instagram_handle end,
         case when v.named then who.instagram_followers_count end,
         who.plan,
         not v.named,
         v.named,
         who.birth_year::integer,
         who.sex::text
    from hist r
    join who on who.id = r.consumer_id
    cross join lateral (select who.social_level = 'instagram' as named) v
   order by r.created_at desc
   limit least(greatest(p_limit, 1), 500)
$function$;

create or replace function public.place_views_log(
  p_place_id uuid, p_before timestamp with time zone default null::timestamp with time zone, p_limit integer default 31, p_customer text default null::text
)
returns table(consumer_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text)
language sql
stable security definer
set search_path to 'public'
as $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when c.id is not null then public.place_shown_handle(c) end,
         case when v.named then i.instagram_followers_count end,
         c.plan,
         not v.named,
         c.id is not null
           and i.instagram_handle is not null
           and i.instagram_verified_at is not null,
         public.place_customer_key(p_place_id, e.consumer_id)
    from public.place_views_events(p_place_id) e
    left join public.consumers c on c.id = e.consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
    cross join lateral (
      select c.id is not null and public.place_activity_visible(c) as named
    ) v
   where (e.consumer_id is null or c.id is not null)
     and (p_before is null or e.created_at < p_before)
     and (p_customer is null or public.place_customer_key(p_place_id, e.consumer_id) = p_customer)
   order by e.created_at desc, e.kind
   limit least(greatest(p_limit, 1), 200)
$function$;

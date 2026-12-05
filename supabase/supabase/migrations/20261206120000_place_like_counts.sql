-- MESITA-5587 — each place keeps a stored count of its shown likes (Genesis J4
-- build task 3, point 29; Pato, 2026-12-04: "Total likes come from a counter
-- kept in step with the likes table").
--
-- Until now place_recent_likers (Home's like bar) and place_activity_people
-- (the place's people line) counted the place's likes on every read
-- (count(*) over ...). The total now lives in place_like_counts, one row per
-- place, and both functions read it. Same arguments, same columns, same
-- answer for the same data.
--
-- WHAT COUNTS is what the two readers counted: a like (kind 'saved') that is
-- not quiet, by a member who is not deleted and not private
-- (consumer_social_level: the test guest, social_private, no birth year, under
-- 19 by the year). The rule is written once, place_like_shown(c).
--
-- WHO KEEPS IT IN STEP
--   place_activity   after insert / update / delete: a like, an unlike, a like
--                    turned quiet (or back) moves the place's count by one.
--   consumers        after update: an account closed (deleted_at), reopened,
--                    made private or public moves the count of every place
--                    that member liked by one. Before delete: a hard-deleted
--                    account takes its likes off first (the cascade that then
--                    removes its place_activity rows finds no member, so it
--                    counts nothing twice).
--   the calendar     a member turns 19 by the year on 1 January with no write
--                    at all, so place_like_counts_recount() runs once a year
--                    (pg_cron, 00:05 UTC on 1 January). It is also the repair
--                    door: select public.place_like_counts_recount();
--
-- TWO AT ONCE: every change is one row-locked statement (insert … on conflict
-- do update set likes = likes + 1, or update … set likes = likes - 1), so two
-- likes on one place both count. A like reads its member under a share lock,
-- so a like and a change of level on the same member cannot miss each other:
-- whichever commits second sees the first. Locks are always taken member
-- first, then the counter.
--
-- The counter never refuses a like: an unlike on a count already at zero
-- stays at zero (greatest(likes - 1, 0)).
--
-- Additive and safe on live data: one new table, three new triggers, two
-- functions replaced in place (create or replace, same signature). Creating
-- the triggers holds place_activity and consumers against writes until this
-- migration commits, so the backfill at the end is exact. Idempotent: every
-- object is created if missing or replaced, and the backfill is a recount.
--
-- Rollback: re-run place_recent_likers and place_activity_people from
-- 20261203003000_drop_vip_and_split_bills.sql (create or replace, section 5),
-- then: select cron.unschedule('place-like-counts-recount');
--   drop trigger place_activity_to_like_counts on public.place_activity;
--   drop trigger consumers_to_like_counts on public.consumers;
--   drop trigger consumers_delete_to_like_counts on public.consumers;
--   drop function internal.place_activity_to_like_counts(), internal.consumers_to_like_counts(),
--     public.place_like_counts_recount(), public.place_like_shown(public.consumers);
--   drop table public.place_like_counts;

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ━━━ The counter ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.place_like_counts (
  place_id uuid primary key references public.places (id) on delete cascade,
  likes integer not null default 0
    constraint place_like_counts_likes_check check (likes >= 0),
  updated_at timestamptz not null default now()
);

comment on table public.place_like_counts is
  'MESITA-5587: a place''s shown likes (place_activity kind saved, not quiet, by a member who is not deleted and not private), kept by triggers on place_activity and consumers. No row = no likes. place_recent_likers and place_activity_people read it. EF-only (RLS, no policies; client privileges revoked).';

alter table public.place_like_counts enable row level security;
revoke all on table public.place_like_counts from public, anon, authenticated;
grant all on table public.place_like_counts to service_role;

-- ━━━ Who counts: one definition ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_like_shown(c public.consumers)
returns boolean
language sql
stable
set search_path = public
as $$
  select c.deleted_at is null
     and public.consumer_social_level(c) <> 'private'
$$;

comment on function public.place_like_shown(public.consumers) is
  'MESITA-5587: whether this member''s likes count on a place: not deleted and not private. The same filter place_recent_likers and place_activity_people apply to who is shown.';

revoke execute on function public.place_like_shown(public.consumers) from public, anon, authenticated;
grant execute on function public.place_like_shown(public.consumers) to service_role;

-- ━━━ A like, an unlike, a like turned quiet ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Trigger functions live in schema internal, never an RPC (MESITA-5454).

create or replace function internal.place_activity_to_like_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old boolean := false;
  v_new boolean := false;
  v_shown boolean;
begin
  if tg_op <> 'INSERT' then
    v_old := old.kind = 'saved' and not old.quiet;
  end if;
  if tg_op <> 'DELETE' then
    v_new := new.kind = 'saved' and not new.quiet;
  end if;

  -- A view, a quiet save, or a like liked again (only its time moves): no
  -- count changes, and no member is read.
  if not v_old and not v_new then
    return null;
  end if;
  if v_old and v_new and old.place_id = new.place_id and old.consumer_id = new.consumer_id then
    return null;
  end if;

  if v_old then
    -- No member row = the account is being hard-deleted, and
    -- consumers_to_like_counts already took its likes off.
    select public.place_like_shown(c) into v_shown
      from public.consumers c
     where c.id = old.consumer_id
       for share;
    if coalesce(v_shown, false) then
      update public.place_like_counts
         set likes = greatest(likes - 1, 0), updated_at = now()
       where place_id = old.place_id;
    end if;
  end if;

  if v_new then
    select public.place_like_shown(c) into v_shown
      from public.consumers c
     where c.id = new.consumer_id
       for share;
    if coalesce(v_shown, false) then
      insert into public.place_like_counts as k (place_id, likes)
      values (new.place_id, 1)
      on conflict (place_id) do update
        set likes = k.likes + 1, updated_at = now();
    end if;
  end if;

  return null;
end;
$$;

comment on function internal.place_activity_to_like_counts() is
  'MESITA-5587: keeps place_like_counts in step with place_activity. A shown like added or removed moves its place''s count by one, in one row-locked statement.';

revoke execute on function internal.place_activity_to_like_counts() from public, anon, authenticated;

drop trigger if exists place_activity_to_like_counts on public.place_activity;
create trigger place_activity_to_like_counts
  after insert or update or delete on public.place_activity
  for each row execute function internal.place_activity_to_like_counts();

-- ━━━ An account closed, reopened, made private or public ━━━━━━━━━━━━━━━━━━━━

create or replace function internal.consumers_to_like_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old boolean := public.place_like_shown(old);
  v_new boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_new := public.place_like_shown(new);
  end if;

  if v_old and not v_new then
    -- Counter rows are locked in place order, so two members leaving at once
    -- cannot wait on each other.
    perform 1
       from public.place_like_counts k
      where k.place_id in (
              select a.place_id from public.place_activity a
               where a.consumer_id = old.id and a.kind = 'saved' and not a.quiet)
      order by k.place_id
        for update;
    update public.place_like_counts k
       set likes = greatest(k.likes - 1, 0), updated_at = now()
     where k.place_id in (
             select a.place_id from public.place_activity a
              where a.consumer_id = old.id and a.kind = 'saved' and not a.quiet);
  elsif v_new and not v_old then
    insert into public.place_like_counts as k (place_id, likes)
    select a.place_id, 1
      from public.place_activity a
     where a.consumer_id = new.id and a.kind = 'saved' and not a.quiet
     order by a.place_id
    on conflict (place_id) do update
      set likes = k.likes + 1, updated_at = now();
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return null;
end;
$$;

comment on function internal.consumers_to_like_counts() is
  'MESITA-5587: keeps place_like_counts in step with a member''s standing. A member who stops being shown (closed, private, hard-deleted) takes one off every place they liked; one who is shown again puts it back.';

revoke execute on function internal.consumers_to_like_counts() from public, anon, authenticated;

drop trigger if exists consumers_to_like_counts on public.consumers;
create trigger consumers_to_like_counts
  after update on public.consumers
  for each row
  when (old.deleted_at is distinct from new.deleted_at
     or old.social_private is distinct from new.social_private
     or old.is_test_guest is distinct from new.is_test_guest
     or old.birth_year is distinct from new.birth_year)
  execute function internal.consumers_to_like_counts();

drop trigger if exists consumers_delete_to_like_counts on public.consumers;
create trigger consumers_delete_to_like_counts
  before delete on public.consumers
  for each row execute function internal.consumers_to_like_counts();

-- ━━━ The recount: the backfill, the yearly birthday, the repair door ━━━━━━━━

create or replace function public.place_like_counts_recount()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed integer;
begin
  -- No like and no change of standing lands while the counts are read and
  -- written (members first, then likes: the order every writer takes them).
  lock table public.consumers in share row exclusive mode;
  lock table public.place_activity in share row exclusive mode;

  with truth as (
    select a.place_id, count(*)::integer as likes
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.kind = 'saved'
       and not a.quiet
       and public.place_like_shown(c)
     group by a.place_id
  ),
  fixed as (
    insert into public.place_like_counts as k (place_id, likes)
    select t.place_id, t.likes from truth t
    on conflict (place_id) do update
      set likes = excluded.likes, updated_at = now()
      where k.likes <> excluded.likes
    returning 1
  ),
  emptied as (
    update public.place_like_counts k
       set likes = 0, updated_at = now()
     where k.likes <> 0
       and not exists (select 1 from truth t where t.place_id = k.place_id)
    returning 1
  )
  select (select count(*) from fixed) + (select count(*) from emptied) into v_changed;

  return v_changed;
end;
$$;

comment on function public.place_like_counts_recount() is
  'MESITA-5587: sets every place''s like count to the number of its shown likes and answers how many counts it changed. The backfill, the 1 January run (a member turns 19 by the year with no write) and the repair door. service_role only.';

revoke execute on function public.place_like_counts_recount() from public, anon, authenticated;
grant execute on function public.place_like_counts_recount() to service_role;

-- ━━━ The two readers read the counter ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_recent_likers(
  p_place_ids uuid[],
  p_limit integer default 3
) returns table (
  place_id uuid,
  created_at timestamptz,
  avatar_url text,
  sex text,
  birth_year integer,
  total bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select t.place_id, t.created_at, t.avatar_url, t.sex, t.birth_year,
         coalesce(k.likes, 0)::bigint as total
    from (
      select a.place_id, a.created_at, c.avatar_url, c.sex, c.birth_year,
             row_number() over (
               partition by a.place_id
               order by (c.avatar_url is null or btrim(c.avatar_url) = ''), a.created_at desc, a.consumer_id
             ) as rn
        from public.place_activity a
        join public.consumers c on c.id = a.consumer_id
       where a.place_id = any (p_place_ids[1:100])
         and a.kind = 'saved'
         and not a.quiet
         and c.deleted_at is null
         and public.consumer_social_level(c) <> 'private'
    ) t
    left join public.place_like_counts k on k.place_id = t.place_id
   where t.rn <= least(greatest(coalesce(p_limit, 3), 1), 5)
   order by t.place_id, t.rn
$$;
comment on function public.place_recent_likers(uuid[], integer) is
  'MESITA-5226, MESITA-5344: Home''s like bar. Per place (up to 100), the non-private likers (at most 5), the newest with a photo first, then the newest without one: photo, sex, birth year, and the place''s total, read from place_like_counts (MESITA-5587). No id, no name. service_role only.';

revoke execute on function public.place_recent_likers(uuid[], integer) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer) to service_role;

create or replace function public.place_activity_people(p_place_id uuid, p_limit integer default 5)
returns table (
  consumer_id uuid,
  kind text,
  created_at timestamp with time zone,
  first_name text,
  avatar_url text,
  instagram_handle text,
  instagram_followers_count integer,
  plan text,
  total bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
    select distinct on (a.consumer_id)
           a.consumer_id, a.kind, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.place_id = p_place_id
       and a.kind = 'saved'
       and not a.quiet
       and c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     order by a.consumer_id, a.created_at desc
  )
  select l.consumer_id, l.kind, l.created_at,
         c.first_name,
         case when public.consumer_social_level(c) = 'instagram' then c.avatar_url end,
         public.place_shown_handle(c),
         null::integer, c.plan,
         coalesce((select k.likes from public.place_like_counts k where k.place_id = p_place_id), 0)::bigint as total
    from latest l
    join public.consumers c on c.id = l.consumer_id
   order by l.created_at desc
   limit greatest(p_limit, 1)
$$;
comment on function public.place_activity_people(uuid, integer) is
  'The place profile''s people line: the latest like of each Public member, first name, with photo and handle at the instagram level (MESITA-5222), newest first, with the total, read from place_like_counts (MESITA-5587). service_role only.';
revoke all on function public.place_activity_people(uuid, integer) from public, anon, authenticated;
grant execute on function public.place_activity_people(uuid, integer) to service_role;

-- ━━━ The backfill ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The triggers above already hold both tables against writes until commit.

select public.place_like_counts_recount();

-- ━━━ 1 January: the members who turned 19 by the year ━━━━━━━━━━━━━━━━━━━━━━━
-- Kill switch: select cron.unschedule('place-like-counts-recount');

select cron.unschedule('place-like-counts-recount')
where exists (select 1 from cron.job where jobname = 'place-like-counts-recount');

select cron.schedule(
  'place-like-counts-recount',
  '5 0 1 1 *',
  $$select public.place_like_counts_recount()$$
);

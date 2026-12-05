-- MESITA-5601 — a place's likes preview: its top three likers, ranked by
-- recency and capped followers, and stored (Genesis J2, J3 and J4 build task
-- 1, point 29; Pato, 2026-12-04: "Compute the top three per place on write or
-- on a short cache. Do not compute it per Home card render").
--
-- Until now place_recent_likers picked the faces on every Home page: the
-- newest likers with a photo first (MESITA-5344). Followers played no part,
-- nothing was stored, and no name left.
--
-- THE SCORE of one shown like (place_like_shown: kind 'saved', not quiet, by
-- a member who is not deleted and not private):
--
--   score = 0.5 ^ (age_hours / H) × log10(1 + min(followers, F_max))
--
-- H, F_max and the count a member with no known follower count stands for are
-- app_config.discovery_config.social: halfLifeHours, followerCap,
-- unknownFollowers (MESITA-5588; 48, 10,000 and 100 when a key is missing, the
-- defaults of _shared/discovery/discovery-config.ts). Followers are
-- consumer_instagram.instagram_followers_count; null, or no Instagram at all,
-- reads the unknown value (MESITA-5589). Recency and capped followers are the
-- only inputs: a photo no longer moves anyone up. Equal scores: the newer
-- like, then the member id.
--
-- The three are ordered by the natural log of that score, which orders them
-- exactly as the score does and cannot underflow: 0.5 ^ (a year / one hour)
-- is below what a double holds, and Postgres raises on it.
--
-- WHERE IT IS STORED: place_like_preview, one row per place: the (at most)
-- three members in order, when each liked, and when the row was computed.
--
-- WHO KEEPS IT FRESH
--   place_activity   after insert / update / delete of a like that shows (or
--                    showed): the place's row is recomputed in the same
--                    transaction. A view or a quiet save touches nothing.
--   the reader       place_recent_likers recomputes a requested place's row
--                    when it is older than 15 minutes, before it answers: a
--                    changed parameter, a follower count read later, a member
--                    who became public or turned 19 reach the preview with no
--                    like written. It never waits: a row another session is
--                    recomputing is answered as stored.
--
-- THE PRIVACY GATE IS APPLIED TWICE: when the three are picked, and again on
-- every read (place_like_shown on the member as they are now). A member who
-- goes private, closes the account or is hard-deleted is gone from the next
-- answer, whatever the stored row says; the next recompute fills the seat.
--
-- TWO AT ONCE: a recompute first takes its place's row (one row lock), then
-- reads the likes in a new statement, so of two likes on one place the one
-- that commits second waits for the first and sees it. Reads take no lock a
-- writer waits on, so the order of locks MESITA-5635 wrote down is unchanged:
-- a like still writes place_activity only, and now also this table's row.
-- A hard-deleted account's cascade recomputes nothing (the reader's gate
-- already hides the member), so two accounts leaving at once cannot wait on
-- each other here. Several likes in one transaction, in no fixed place order,
-- can still deadlock with another such transaction; no caller writes two
-- likes in one transaction today (same note as MESITA-5635).
--
-- THE ANSWER of place_recent_likers grows two columns: first_name, only on
-- the first row of each place (the lead), and initials on every row. No id
-- leaves. It returns at most three rows per place (it was five; the one
-- caller asks for three). It is volatile now, because it may recompute.
--
-- Additive and safe on live data: one new table, one new trigger, four new
-- functions, one function recreated with the same name and arguments (its
-- row type grows, so it is dropped and created in this one transaction; the
-- Edge Function live before this deploys reads the columns it knows by name).
-- Creating the trigger holds place_activity against writes until this
-- migration commits, so the backfill at the end is exact. Idempotent.
--
-- Rollback: re-run place_recent_likers from
-- 20261207130000_place_like_counts.sql (drop it first: the row type shrinks),
-- then:
--   drop trigger place_activity_to_like_preview on public.place_activity;
--   drop function internal.place_activity_to_like_preview(),
--     internal.place_like_preview_refresh(uuid, boolean),
--     internal.place_like_preview_refresh_stale(uuid[]),
--     internal.place_like_preview_compute(uuid[], timestamptz),
--     internal.place_like_rank(timestamptz, integer, timestamptz, double precision, double precision, double precision),
--     internal.place_like_ranking_params();
--   drop table public.place_like_preview;

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ━━━ The stored three ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.place_like_preview (
  place_id uuid primary key references public.places (id) on delete cascade,
  consumer_ids uuid[] not null default '{}',
  liked_ats timestamptz[] not null default '{}',
  refreshed_at timestamptz not null default now(),
  constraint place_like_preview_three_check
    check (cardinality(consumer_ids) <= 3 and cardinality(consumer_ids) = cardinality(liked_ats))
);

comment on table public.place_like_preview is
  'MESITA-5601: a place''s likes preview: its top three shown likers in order (consumer_ids), when each liked (liked_ats), and when the row was computed. Ranked by 0.5^(age_hours/H) × log10(1 + min(followers, F_max)), parameters in app_config.discovery_config.social. Recomputed by a trigger on place_activity and by place_recent_likers when older than 15 minutes. EF-only (RLS, no policies; client privileges revoked).';

alter table public.place_like_preview enable row level security;
revoke all on table public.place_like_preview from public, anon, authenticated;
grant all on table public.place_like_preview to service_role;

-- ━━━ The parameters, read from configuration ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The bounds and the defaults are SOCIAL_LIKES_BOUNDS and DEFAULT_SOCIAL in
-- _shared/discovery/discovery-config.ts: a stored number outside its bounds is
-- clamped, a missing or non-numeric one reads its default.

create or replace function internal.place_like_ranking_params()
returns table (half_life_hours double precision, follower_cap double precision, unknown_followers double precision)
language sql
stable
security definer
set search_path = public
as $$
  with social as (
    select coalesce(
             (select c.discovery_config -> 'social' from public.app_config c where c.id = 1),
             '{}'::jsonb) as s
  )
  select
    case when jsonb_typeof(s -> 'halfLifeHours') = 'number'
         then least(8760::double precision, greatest(1::double precision, round((s ->> 'halfLifeHours')::double precision)))
         else 48::double precision end,
    case when jsonb_typeof(s -> 'followerCap') = 'number'
         then least(10000000::double precision, greatest(1::double precision, round((s ->> 'followerCap')::double precision)))
         else 10000::double precision end,
    case when jsonb_typeof(s -> 'unknownFollowers') = 'number'
         then least(100000::double precision, greatest(0::double precision, round((s ->> 'unknownFollowers')::double precision)))
         else 100::double precision end
    from social
$$;

comment on function internal.place_like_ranking_params() is
  'MESITA-5601: the three likes-ranking parameters from app_config.discovery_config.social (halfLifeHours, followerCap, unknownFollowers), clamped to their bounds; 48, 10000 and 100 when missing.';

revoke execute on function internal.place_like_ranking_params() from public, anon, authenticated;

-- ━━━ The order of one like ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- ln(score) = ln(log10(1 + min(followers, F_max))) − ln 2 × age_hours / H.
-- A follower term of zero (0 followers, or unknown set to 0) is −Infinity:
-- such likes rank last and, among themselves, by recency. A like dated in the
-- future has age zero. Reads no table, so it stays invoker.

create or replace function internal.place_like_rank(
  p_liked_at timestamptz,
  p_followers integer,
  p_now timestamptz,
  p_half_life_hours double precision,
  p_follower_cap double precision,
  p_unknown_followers double precision
) returns double precision
language sql
immutable
set search_path = public
as $$
  select case
           when least(coalesce(p_followers::double precision, p_unknown_followers), p_follower_cap) <= 0
             then '-Infinity'::double precision
           else ln(log10(1 + least(coalesce(p_followers::double precision, p_unknown_followers), p_follower_cap)))
                - ln(2::double precision)
                  * greatest(extract(epoch from (p_now - p_liked_at))::double precision / 3600, 0)
                  / p_half_life_hours
         end
$$;

comment on function internal.place_like_rank(timestamptz, integer, timestamptz, double precision, double precision, double precision) is
  'MESITA-5601: the natural log of a like''s score, 0.5^(age_hours/H) × log10(1 + min(followers, F_max)); null followers read the unknown value. Same order as the score, and it cannot underflow.';

revoke execute on function internal.place_like_rank(timestamptz, integer, timestamptz, double precision, double precision, double precision) from public, anon, authenticated;

-- ━━━ The top three of each place, computed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.place_like_preview_compute(
  p_place_ids uuid[],
  p_now timestamptz default now()
) returns table (place_id uuid, consumer_ids uuid[], liked_ats timestamptz[])
language sql
stable
security definer
set search_path = public
as $$
  select r.place_id,
         array_agg(r.consumer_id order by r.rn),
         array_agg(r.created_at order by r.rn)
    from (
      select a.place_id, a.consumer_id, a.created_at,
             row_number() over (
               partition by a.place_id
               order by internal.place_like_rank(a.created_at, i.instagram_followers_count, p_now,
                          pr.half_life_hours, pr.follower_cap, pr.unknown_followers) desc,
                        a.created_at desc, a.consumer_id
             ) as rn
        from public.place_activity a
        join public.consumers c on c.id = a.consumer_id
        left join public.consumer_instagram i on i.consumer_id = c.id
       cross join internal.place_like_ranking_params() pr
       where a.place_id = any (p_place_ids)
         and a.kind = 'saved'
         and not a.quiet
         and public.place_like_shown(c)
    ) r
   where r.rn <= 3
   group by r.place_id
$$;

comment on function internal.place_like_preview_compute(uuid[], timestamptz) is
  'MESITA-5601: for each place asked for that has a shown like, its top three likers in order and when each liked. Writes nothing.';

revoke execute on function internal.place_like_preview_compute(uuid[], timestamptz) from public, anon, authenticated;

-- ━━━ Recompute one place (a like was written) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Two statements on purpose: the first takes the place's row and waits for
-- any other recompute of it; the second reads the likes afresh, so it sees
-- what that other session committed. p_create is false on a delete: the place
-- itself may be going, and a row for it could not be inserted.

create or replace function internal.place_like_preview_refresh(p_place_id uuid, p_create boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_create then
    insert into public.place_like_preview as v (place_id, refreshed_at)
    values (p_place_id, now())
    on conflict (place_id) do update set refreshed_at = excluded.refreshed_at;
  else
    update public.place_like_preview v set refreshed_at = now() where v.place_id = p_place_id;
    if not found then
      return;
    end if;
  end if;

  update public.place_like_preview v
     set consumer_ids = coalesce(t.consumer_ids, '{}'),
         liked_ats = coalesce(t.liked_ats, '{}'),
         refreshed_at = now()
    from (select p_place_id as place_id) s
    left join internal.place_like_preview_compute(array[p_place_id]) t on t.place_id = s.place_id
   where v.place_id = s.place_id;
end;
$$;

comment on function internal.place_like_preview_refresh(uuid, boolean) is
  'MESITA-5601: recomputes one place''s stored top three. Takes the place''s row first, then reads the likes in a new statement, so two likes at once are both seen by whichever commits second.';

revoke execute on function internal.place_like_preview_refresh(uuid, boolean) from public, anon, authenticated;

-- ━━━ Recompute the stale rows of a page (a read) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Stale = computed more than 15 minutes ago. Rows are taken in place order
-- and a row another session holds is skipped, so a read never waits and can
-- be no part of a deadlock. A place with no row has no shown like on record
-- (the trigger writes the row with the first like), so there is nothing to
-- recompute for it.

create or replace function internal.place_like_preview_refresh_stale(p_place_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stale uuid[];
begin
  select array_agg(s.place_id) into v_stale
    from (
      select v.place_id
        from public.place_like_preview v
       where v.place_id = any (p_place_ids)
         and v.refreshed_at < now() - interval '15 minutes'
       order by v.place_id
         for update skip locked
    ) s;

  if v_stale is null then
    return 0;
  end if;

  update public.place_like_preview v
     set consumer_ids = coalesce(t.consumer_ids, '{}'),
         liked_ats = coalesce(t.liked_ats, '{}'),
         refreshed_at = now()
    from unnest(v_stale) s (place_id)
    left join internal.place_like_preview_compute(v_stale) t on t.place_id = s.place_id
   where v.place_id = s.place_id;

  return cardinality(v_stale);
end;
$$;

comment on function internal.place_like_preview_refresh_stale(uuid[]) is
  'MESITA-5601: recomputes the stored top three of each place asked for whose row is older than 15 minutes, and answers how many. Skips a row another session holds; never waits.';

revoke execute on function internal.place_like_preview_refresh_stale(uuid[]) from public, anon, authenticated;

-- ━━━ A like, an unlike, a like turned quiet, a like liked again ━━━━━━━━━━━━━

create or replace function internal.place_activity_to_like_preview()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old boolean := false;
  v_new boolean := false;
begin
  if tg_op <> 'INSERT' then
    v_old := old.kind = 'saved' and not old.quiet;
  end if;
  if tg_op <> 'DELETE' then
    v_new := new.kind = 'saved' and not new.quiet;
  end if;

  -- The like left this place (an unlike, turned quiet, or moved).
  if v_old and not (v_new and new.place_id = old.place_id) then
    -- No member row = the account is being hard-deleted. The reader's gate
    -- already hides the member and the next recompute fills the seat, so the
    -- cascade takes no row here.
    if exists (select 1 from public.consumers c where c.id = old.consumer_id) then
      perform internal.place_like_preview_refresh(old.place_id, false);
    end if;
  end if;

  -- The like is on this place now (new, back from quiet, or its time moved).
  if v_new then
    perform internal.place_like_preview_refresh(new.place_id, true);
  end if;

  return null;
end;
$$;

comment on function internal.place_activity_to_like_preview() is
  'MESITA-5601: keeps place_like_preview fresh on write. A shown like added, removed, turned quiet or liked again recomputes its place''s top three in the same transaction.';

revoke execute on function internal.place_activity_to_like_preview() from public, anon, authenticated;

-- Fires after place_activity_to_like_counts (triggers run in name order).
drop trigger if exists place_activity_to_like_preview on public.place_activity;
create trigger place_activity_to_like_preview
  after insert or update or delete on public.place_activity
  for each row execute function internal.place_activity_to_like_preview();

-- ━━━ The reader reads the stored three and the stored total ━━━━━━━━━━━━━━━━━
-- contract-drop-ok: unused the name stays: recreated below with the same arguments and two more columns; the live caller reads its columns by name
drop function if exists public.place_recent_likers(uuid[], integer);
create function public.place_recent_likers(
  p_place_ids uuid[],
  p_limit integer default 3
) returns table (
  place_id uuid,
  created_at timestamptz,
  avatar_url text,
  sex text,
  birth_year integer,
  total bigint,
  first_name text,
  initials text
)
language sql
volatile
security definer
set search_path = public
as $$
  select internal.place_like_preview_refresh_stale(p_place_ids[1:100]);

  select t.place_id, t.liked_at, t.avatar_url, t.sex, t.birth_year,
         coalesce(k.likes, 0)::bigint as total,
         case when t.rn = 1 then nullif(btrim(t.first_name), '') end as first_name,
         nullif(upper(left(btrim(coalesce(t.first_name, '')), 1) || left(btrim(coalesce(t.last_name, '')), 1)), '') as initials
    from (
      select v.place_id, u.liked_at, c.avatar_url, c.sex, c.birth_year, c.first_name, c.last_name,
             row_number() over (partition by v.place_id order by u.pos) as rn
        from public.place_like_preview v
       cross join lateral unnest(v.consumer_ids, v.liked_ats) with ordinality as u (consumer_id, liked_at, pos)
        join public.consumers c on c.id = u.consumer_id
       where v.place_id = any (p_place_ids[1:100])
         and public.place_like_shown(c)
    ) t
    left join public.place_like_counts k on k.place_id = t.place_id
   where t.rn <= least(greatest(coalesce(p_limit, 3), 1), 3)
   order by t.place_id, t.rn
$$;

comment on function public.place_recent_likers(uuid[], integer) is
  'MESITA-5226, MESITA-5601: Home''s likes preview. Per place (up to 100), its stored top three shown likers (place_like_preview: ranked by recency and capped followers), each with photo, sex, birth year and initials; the first row of a place also carries the lead''s first name; and the place''s total from place_like_counts (MESITA-5587). A member who is private or deleted now is never returned. Recomputes a stored row older than 15 minutes first. No id. service_role only.';

revoke execute on function public.place_recent_likers(uuid[], integer) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer) to service_role;

-- ━━━ The backfill ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Every place with a like on record gets its row. The trigger above already
-- holds place_activity against writes until commit.

insert into public.place_like_preview as v (place_id, consumer_ids, liked_ats, refreshed_at)
select p.place_id, coalesce(t.consumer_ids, '{}'), coalesce(t.liked_ats, '{}'), now()
  from (select distinct a.place_id from public.place_activity a where a.kind = 'saved' and not a.quiet) p
  left join internal.place_like_preview_compute(
              (select coalesce(array_agg(distinct a.place_id), '{}') from public.place_activity a
                where a.kind = 'saved' and not a.quiet)) t
    on t.place_id = p.place_id
on conflict (place_id) do update
  set consumer_ids = excluded.consumer_ids,
      liked_ats = excluded.liked_ats,
      refreshed_at = excluded.refreshed_at;

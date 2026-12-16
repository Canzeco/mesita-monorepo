-- MESITA-7107 — a place keeps its identity when Google changes its Place ID.
--
-- places.id is the place; Google's Place ID is a link that Google may change.
--   1. place_google_ids: every Google Place ID a place has had. One ID belongs
--      to one place until staff release it; the current one has no retired_at. A trigger on
--      place_google keeps it, so no writer can change the ID and skip it.
--   2. place_google_checks: when Google last confirmed the current ID, and the
--      problem a person must look at (gone, moved, taken).
--   3. place_google_id_change: the one door that changes a place's current ID;
--      place_google_check_write and place_google_id_release beside it.
--   4. place_google_ids_due: the places whose ID nobody confirmed in a while.
--   5. Job check-google-ids, daily.
--
-- KILL SWITCH: select cron.unschedule('check-google-ids');
-- Additive. Rollback: unschedule the job; drop the two triggers' functions,
-- the functions and the two tables. place_google is not changed.

-- ━━━ 1. The history ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table public.place_google_ids (
  google_place_id text primary key check (btrim(google_place_id) <> ''),
  place_id uuid not null references public.places (id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  retired_at timestamptz,
  source text not null default 'create' check (source in ('create', 'google', 'search', 'staff'))
);
create unique index place_google_ids_current_idx on public.place_google_ids (place_id) where retired_at is null;
create index place_google_ids_place_idx on public.place_google_ids (place_id);
comment on table public.place_google_ids is
  'MESITA-7107: every Google Place ID a place has had. One ID belongs to one place until staff release it; retired_at is null on the current one (place_google.google_place_id). source: create, google (Google answered a new ID), search (the old one was gone and one listing matched), staff. Kept by a trigger. EF-only.';

create table public.place_google_checks (
  place_id uuid primary key references public.places (id) on delete cascade,
  confirmed_at timestamptz,
  problem text check (problem in ('gone', 'moved', 'taken')),
  problem_at timestamptz,
  candidate_google_place_id text,
  constraint place_google_checks_problem_chk check ((problem is null) = (problem_at is null)
    and (problem is not null or candidate_google_place_id is null))
);
create index place_google_checks_problem_idx on public.place_google_checks (problem_at desc) where problem is not null;
comment on table public.place_google_checks is
  'MESITA-7107: when Google last confirmed a place''s current ID, and what staff must look at. gone: Google no longer knows the ID and no single listing matched. moved: the business closed and Google names its new listing. taken: the new ID already belongs to another Mesita place. EF-only.';

alter table public.place_google_ids enable row level security;
alter table public.place_google_checks enable row level security;
revoke all on table public.place_google_ids, public.place_google_checks from public, anon, authenticated;
grant all on table public.place_google_ids, public.place_google_checks to service_role;

insert into public.place_google_ids (google_place_id, place_id, first_seen_at)
select g.google_place_id, g.place_id, p.created_at
  from public.place_google g
  join public.places p on p.id = g.place_id
 where btrim(coalesce(g.google_place_id, '')) <> '';

create function internal.place_google_id_history()
 returns trigger
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_id text := nullif(btrim(coalesce(new.google_place_id, '')), '');
  v_holder uuid;
begin
  if tg_op = 'UPDATE' and new.google_place_id is not distinct from old.google_place_id then
    return null;
  end if;
  update public.place_google_ids set retired_at = now()
   where place_id = new.place_id and retired_at is null and google_place_id is distinct from v_id;
  if v_id is null then return null; end if;

  insert into public.place_google_ids as h (google_place_id, place_id)
  values (v_id, new.place_id)
  on conflict (google_place_id) do update set retired_at = null
   where h.place_id = excluded.place_id
  returning h.place_id into v_holder;
  if v_holder is null then
    raise exception 'google_place_id % belongs to another place', v_id using errcode = '23505';
  end if;
  return null;
end;
$function$;
revoke all on function internal.place_google_id_history() from public, anon, authenticated;

create trigger place_google_id_history_trg
  after insert or update of google_place_id on public.place_google
  for each row execute function internal.place_google_id_history();

-- ━━━ 2. The door ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function public.place_google_id_change(
  p_place_id uuid,
  p_old_id text,
  p_new_id text,
  p_source text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_new text := nullif(btrim(coalesce(p_new_id, '')), '');
  v_current text;
  v_holder uuid;
  v_holder_retired timestamptz;
begin
  if v_new is null or p_source is null or p_source not in ('google', 'search', 'staff') then
    raise exception 'place_google_id_change: bad input' using errcode = '22023';
  end if;
  -- Two places reaching for one ID take turns.
  perform pg_advisory_xact_lock(hashtextextended('google_place_id:' || v_new, 0));
  select google_place_id into v_current from public.place_google where place_id = p_place_id for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if v_current = v_new then return jsonb_build_object('outcome', 'same'); end if;
  -- Someone changed it since the caller read it: decide nothing on old facts.
  if v_current is distinct from p_old_id then return jsonb_build_object('outcome', 'stale'); end if;
  -- A Rebuild in flight read the old listing: its write would land under the new ID.
  if exists (select 1 from public.places where id = p_place_id and content_status = 'generating') then
    return jsonb_build_object('outcome', 'enriching');
  end if;

  select place_id, retired_at into v_holder, v_holder_retired from public.place_google_ids where google_place_id = v_new;
  -- Staff may take an ID from a duplicate already disabled or deleted: that
  -- place is left with no Google listing.
  if v_holder <> p_place_id and v_holder_retired is null and p_source = 'staff'
     and exists (select 1 from public.places where id = v_holder and status in ('paused', 'archived')) then
    update public.place_google set google_place_id = null where place_id = v_holder;
    delete from public.place_google_ids where google_place_id = v_new;
    v_holder := null;
  end if;
  if v_holder is not null and v_holder <> p_place_id then
    -- A person reads the refusal; only an automatic change leaves a flag.
    if p_source = 'staff' then return jsonb_build_object('outcome', 'taken', 'place_id', v_holder); end if;
    insert into public.place_google_checks (place_id, problem, problem_at, candidate_google_place_id)
    values (p_place_id, 'taken', now(), v_new)
    on conflict (place_id) do update
      set problem = 'taken', problem_at = now(), candidate_google_place_id = v_new;
    return jsonb_build_object('outcome', 'taken', 'place_id', v_holder);
  end if;

  update public.place_google set google_place_id = v_new where place_id = p_place_id;
  update public.place_google_ids set source = p_source where google_place_id = v_new;
  insert into public.place_google_checks (place_id, confirmed_at) values (p_place_id, now())
  on conflict (place_id) do update
    set confirmed_at = now(), problem = null, problem_at = null, candidate_google_place_id = null;
  return jsonb_build_object('outcome', 'changed');
end;
$function$;
comment on function public.place_google_id_change(uuid, text, text, text) is
  'MESITA-7107: the one door that changes a place''s current Google Place ID; the old one stays in place_google_ids. Outcomes: changed, same, stale (p_old_id is no longer current), enriching (a Rebuild is running), taken (another place holds or held the new ID: nothing changed, and flagged for staff unless staff asked), not_found. Staff may take an ID from a disabled or deleted place.';

-- What Google said about an ID, written only while the place still has it: a
-- slow check never marks the ID staff set meanwhile.
create function public.place_google_check_write(
  p_place_id uuid,
  p_google_place_id text,
  p_problem text,
  p_candidate text
)
 returns boolean
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
begin
  perform 1 from public.place_google where place_id = p_place_id and google_place_id = p_google_place_id for update;
  if not found then return false; end if;
  insert into public.place_google_checks (place_id, confirmed_at, problem, problem_at, candidate_google_place_id)
  values (p_place_id, case when p_problem is null then now() end, p_problem, case when p_problem is not null then now() end, p_candidate)
  on conflict (place_id) do update
    set confirmed_at = coalesce(excluded.confirmed_at, place_google_checks.confirmed_at),
        problem = excluded.problem, problem_at = excluded.problem_at,
        candidate_google_place_id = excluded.candidate_google_place_id;
  return true;
end;
$function$;
comment on function public.place_google_check_write(uuid, text, text, text) is
  'MESITA-7107: Google confirmed this ID (p_problem null), or staff must look at it. False, and nothing written, when the place no longer has that ID.';

-- An ID that was never this place's: staff take it out of the history, so the
-- business it belongs to can be added or given it.
create function public.place_google_id_release(p_place_id uuid, p_google_place_id text)
 returns boolean
 language sql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  with gone as (
    delete from public.place_google_ids
     where place_id = p_place_id and google_place_id = p_google_place_id and retired_at is not null
    returning 1
  )
  select exists (select 1 from gone);
$function$;
comment on function public.place_google_id_release(uuid, text) is
  'MESITA-7107: take an ID the place no longer has out of its history (staff: it was never this place''s). False when it is the current one or not in the history.';

-- ━━━ 3. The places to ask Google about ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function public.place_google_ids_due(p_before timestamptz, p_retry_before timestamptz, p_limit integer)
 returns table (place_id uuid, google_place_id text)
 language sql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select g.place_id, g.google_place_id
    from public.place_google g
    join public.places p on p.id = g.place_id
    left join public.place_google_checks c on c.place_id = g.place_id
   where g.google_place_id is not null
     and p.status in ('active', 'paused')
     and p.closed_at is null
     and case when c.problem is null
              then coalesce(c.confirmed_at, p.created_at) < p_before
              -- A lost listing may come back; moved and taken wait for a person.
              else c.problem = 'gone' and c.problem_at < p_retry_before end
   order by coalesce(c.confirmed_at, p.created_at), g.place_id
   limit greatest(0, least(p_limit, 500));
$function$;
comment on function public.place_google_ids_due(timestamptz, timestamptz, integer) is
  'MESITA-7107: shown and hidden places whose Google Place ID nobody confirmed since p_before, and lost ones last tried before p_retry_before; oldest first.';

revoke all on function public.place_google_id_change(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.place_google_ids_due(timestamptz, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.place_google_check_write(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.place_google_id_release(uuid, text) from public, anon, authenticated;
grant execute on function public.place_google_id_change(uuid, text, text, text) to service_role;
grant execute on function public.place_google_check_write(uuid, text, text, text) to service_role;
grant execute on function public.place_google_id_release(uuid, text) to service_role;
grant execute on function public.place_google_ids_due(timestamptz, timestamptz, integer) to service_role;

-- ━━━ 4. The daily job ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select cron.unschedule('check-google-ids')
where exists (select 1 from cron.job where jobname = 'check-google-ids');

select cron.schedule(
  'check-google-ids',
  '35 9 * * *',
  $$
  select internal.cron_http_post(
    job := 'check-google-ids',
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-google-ids-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

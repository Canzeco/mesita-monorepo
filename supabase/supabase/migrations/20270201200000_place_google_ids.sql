-- MESITA-7107 — a place keeps its identity when Google changes its Place ID.
--
-- places.id is the place; Google's Place ID is a link that Google may change.
--   1. place_google_ids: every Google Place ID a place has had. One ID belongs
--      to one place, for good; the current one has no retired_at. A trigger on
--      place_google keeps it, so no writer can change the ID and skip it.
--   2. place_google_checks: when Google last confirmed the current ID, and the
--      problem a person must look at (gone, moved, taken).
--   3. place_google_id_change: the one door that changes a place's current ID.
--   4. place_google_ids_due: the places whose ID nobody confirmed in a while.
--   5. Job check-google-ids, daily.
--
-- KILL SWITCH: select cron.unschedule('check-google-ids');
-- Additive. Rollback: unschedule the job; drop the two triggers' functions,
-- the two functions and the two tables. place_google is not changed.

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
  'MESITA-7107: every Google Place ID a place has had. One ID belongs to one place for good; retired_at is null on the current one (place_google.google_place_id). source: create, google (Google answered a new ID), search (the old one was gone and one listing matched), staff. Kept by a trigger. EF-only.';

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

  select place_id into v_holder from public.place_google_ids where google_place_id = v_new;
  if v_holder is not null and v_holder <> p_place_id then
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
  'MESITA-7107: the one door that changes a place''s current Google Place ID; the old one stays in place_google_ids. Outcomes: changed, same, stale (p_old_id is no longer current), taken (another place holds or held the new ID: flagged for staff, nothing changed), not_found.';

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
grant execute on function public.place_google_id_change(uuid, text, text, text) to service_role;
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

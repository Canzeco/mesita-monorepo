-- MESITA-7470 — Impressions (Pato, 2026-12-19: "how many times a place is
-- saw, even if i didn't clicked the profile").
--
-- An impression is a place's card on a guest's screen: half of it, for one
-- second. The apps watch their cards and send batches to
-- consumer-impressions-record, which adds them here.
--
-- A COUNT, NEVER A LOG: one row per place, hour and source. Nobody who saw a
-- card is stored. The hour (not the day) keeps the number on the same rolling
-- windows as Clicks (business-place-views-get's period).
--
-- Additive. Rollback: drop the two functions, the table and the limit row.

create table public.place_impressions (
  place_id uuid not null references public.places (id) on delete cascade,
  hour timestamptz not null,
  source text not null,
  impressions bigint not null,
  primary key (place_id, hour, source),
  constraint place_impressions_source check (source in ('home', 'search', 'memo', 'social')),
  constraint place_impressions_positive check (impressions > 0)
);

comment on table public.place_impressions is
  'MESITA-7470: how many times a place''s card was on a guest''s screen, per hour and source. A count: it never says who. Written by place_impressions_add, service_role only.';

alter table public.place_impressions enable row level security;
revoke all on table public.place_impressions from public, anon, authenticated;
grant select, insert, update on table public.place_impressions to service_role;

create function public.place_impressions_add(p_place_ids uuid[], p_source text)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  -- Each place once per call; an id that is no place is dropped. Ordered, so
  -- two batches that share places lock their rows in one order.
  insert into public.place_impressions (place_id, hour, source, impressions)
  select p.id, date_trunc('hour', now()), p_source, 1
    from public.places p
   where p.id = any(p_place_ids)
   order by p.id
  on conflict (place_id, hour, source)
  do update set impressions = public.place_impressions.impressions + 1
$function$;

comment on function public.place_impressions_add(uuid[], text) is
  'MESITA-7470: one more impression for each place of a batch, in the hour''s row. service_role only.';

revoke all on function public.place_impressions_add(uuid[], text) from public;
revoke execute on function public.place_impressions_add(uuid[], text) from anon, authenticated;
grant execute on function public.place_impressions_add(uuid[], text) to service_role;

create function public.place_impressions_count(p_place_id uuid, p_since timestamptz default null)
returns bigint
language sql
stable security definer
set search_path to 'public'
as $function$
  select coalesce(sum(i.impressions), 0)::bigint
    from public.place_impressions i
   where i.place_id = p_place_id
     and (p_since is null or i.hour >= date_trunc('hour', p_since))
$function$;

comment on function public.place_impressions_count(uuid, timestamptz) is
  'MESITA-7470: a place''s impressions since an instant (its whole hour), or all. service_role only.';

revoke all on function public.place_impressions_count(uuid, timestamptz) from public;
revoke execute on function public.place_impressions_count(uuid, timestamptz) from anon, authenticated;
grant execute on function public.place_impressions_count(uuid, timestamptz) to service_role;

-- The door is open to the public project key. A batch leaves an app at most
-- every 10 seconds, so an honest hour is 360 at the very most.
insert into public.app_limits (key, max, window_seconds) values
  ('impression_batches_per_caller_hour', 400, 3600)
on conflict (key) do nothing;

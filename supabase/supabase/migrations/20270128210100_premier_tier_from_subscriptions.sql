-- MESITA-6464 (pricing plan step 2, part 4 of 5): the Premier level reads
-- subscriptions too.
--
-- places.premier_tier keeps one writer, place_premier_recompute. It now takes
-- the higher of two sources:
--
--   1. the one-time 365-day years in place_manual_premier
--      (premier_manual_tier, unchanged), read until the last one expires;
--   2. the place's live subscription row in premier_subscriptions
--      (MESITA-6461): status active or past_due only.
--
-- Not premier_active(): that reader also counts the reservations
-- pending_checkout and unknown, so a second Checkout is refused while one is
-- open. An unpaid reservation grants no level. past_due keeps the level while
-- Stripe retries; canceled and refunded_duplicate drop it at the next
-- recompute (the webhook handlers, C8, call place_premier_recompute for the
-- place on every transition).
--
-- place_premiers_recompute_due() (pg_cron recompute-premier, every 5 min)
-- also sweeps places with a live subscription row, so a row the webhook
-- missed reaches its place within one run. It already sweeps every place with
-- premier_tier > 0, which drops a level whose row has ended.
--
-- Rollback: restore both bodies from 20270128140900_premier_tier_expand.sql.

create or replace function public.place_premier_recompute(p_place_id uuid)
returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_tier smallint;
begin
  v_tier := greatest(
    coalesce(public.premier_manual_tier(p_place_id), 0),
    coalesce((
      select max(s.tier)
        from public.premier_subscriptions s
       where s.place_id = p_place_id
         and s.status in ('active', 'past_due')
    ), 0)
  )::smallint;

  update public.places
     set premier_tier = v_tier
   where id = p_place_id
     and premier_tier is distinct from v_tier;

  return v_tier;
end;
$function$;

comment on function public.place_premier_recompute(uuid) is
  'MESITA-6464: the one writer of places.premier_tier. The higher of the running one-time years (premier_manual_tier) and the live subscription (premier_subscriptions status active or past_due; reservations grant nothing).';

create or replace function public.place_premiers_recompute_due()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id as place_id from public.places where premier_tier > 0
    union
    select place_id from public.place_manual_premier
     where starts_at > now() - interval '70 minutes'
    union
    select place_id from public.premier_subscriptions
     where status in ('active', 'past_due')
  loop
    perform public.place_premier_recompute(r.place_id);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

comment on function public.place_premiers_recompute_due() is
  'MESITA-6464: pg_cron recompute-premier. Recomputes every place with a level, a year that started in the last 70 minutes, or a live subscription row (active, past_due).';

comment on column public.places.premier_tier is
  'Premier level: 0 none, 1 Pro, 2 Max. Written only by place_premier_recompute: the higher of place_manual_premier and the live premier_subscriptions row (MESITA-6464).';

-- create or replace keeps the grants; restate them so the file stands alone.
revoke all on function public.place_premier_recompute(uuid) from public, anon, authenticated;
revoke all on function public.place_premiers_recompute_due() from public, anon, authenticated;
grant execute on function public.place_premier_recompute(uuid) to service_role;
grant execute on function public.place_premiers_recompute_due() to service_role;

-- MESITA-7317: drop the Premier subscription schema (last step of MESITA-7304).
-- Premier is sold only as one-time years (Pato 2026-12-11); the yearly
-- subscription never sold. Live 2026-12-18: premier_subscriptions,
-- premier_owner_emails and premier_renewal_reminders hold 0 rows, and no
-- consumer_notifications row has a Premier subscription kind. No Edge Function
-- reads or writes any of it since #7090 and #7091.
--
-- 1. A place's level is the one-time years only: place_premier_recompute and
--    place_premiers_recompute_due lose the subscription leg.
-- 2. The subscription functions, the upgrade_paid trigger function and the
--    three tables go.
--
-- Rollback: re-run the 20270128210000…20270128248000 Premier subscription
-- migrations and 20270128220000_upgrade_funnel.sql's trigger; nothing held a row.

-- 1. The level.
create or replace function public.place_premier_recompute(p_place_id uuid)
 returns smallint
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_tier smallint;
begin
  v_tier := coalesce(public.premier_manual_tier(p_place_id), 0)::smallint;

  update public.places
     set premier_tier = v_tier
   where id = p_place_id
     and premier_tier is distinct from v_tier;

  return v_tier;
end;
$function$;

create or replace function public.place_premiers_recompute_due()
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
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
  loop
    perform public.place_premier_recompute(r.place_id);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

-- 2. The subscription path.
-- contract-drop-ok: #7091
drop function if exists public.premier_active(uuid);
-- contract-drop-ok: #7091
drop function if exists public.premier_subscription_sync(uuid, jsonb);
-- contract-drop-ok: #7091
drop function if exists public.premier_subscription_mark_duplicate(uuid, text, jsonb);
-- contract-drop-ok: #7091
drop function if exists public.premier_subscription_notice(uuid, text, text);
-- contract-drop-ok: #7091
drop function if exists public.premier_subscription_set_override(uuid, smallint, timestamptz, uuid, text);
-- contract-drop-ok: #7091
drop function if exists public.premier_take_over_notice(uuid);
-- contract-drop-ok: #7091
drop function if exists public.premier_renewal_remind(uuid, timestamptz, uuid, text, integer, text);

-- contract-drop-ok: #7091
drop table if exists public.premier_renewal_reminders;
-- contract-drop-ok: #7091
drop table if exists public.premier_owner_emails;
-- contract-drop-ok: #7091
drop table if exists public.premier_subscriptions;

drop function if exists internal.premier_subscription_upgrade_paid();
drop index if exists public.consumer_notifications_premier_take_over_key;

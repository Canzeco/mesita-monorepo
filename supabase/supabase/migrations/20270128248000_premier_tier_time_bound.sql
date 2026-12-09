-- MESITA-6483 (C27): a Premier year that has ended stops granting the tier
-- even if Stripe's last event is lost.
--
-- place_premier_recompute counted every active or past_due row with no date
-- check, so only customer.subscription.deleted ended a row. If that event
-- never arrived (the endpoint down past Stripe's 3 days of retries, a
-- signature or metadata error, dunning set to "mark unpaid"), the place kept
-- Pro or Max forever without paying.
--
-- Now a live row counts only while
--   current_period_end is null or current_period_end > now() - 3 days.
-- A renewal moves current_period_end on the moment Stripe opens the new
-- invoice (even one that then fails: past_due keeps the tier through Stripe's
-- retries with the new period), so a paid or retrying year is never cut;
-- only a row whose period ended 3 days ago with no word from Stripe stops
-- granting. The 3 days are Stripe's webhook retry window. cron-premier-sync
-- re-reads such rows from Stripe a few hours after their period ends and
-- rewrites them (premier_subscription_sync), so a row that really renewed is
-- put right long before the bound bites.
--
-- Unchanged: the higher of the running one-time years (premier_manual_tier,
-- the packs, until C21 removes them) and the live row; the operator's
-- tier_override wins over the row's tier while tier_override_until is in the
-- future, but it does not keep a lapsed row alive (an operator who wants to
-- grant past the paid period uses a manual year). The 5-minute sweep
-- (place_premiers_recompute_due) already reaches every place with a level,
-- so a lapsed row drops its place within one run.
--
-- Rollback: restore place_premier_recompute from
-- 20270128212000_premier_subscription_tier_override.sql.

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
      select max(case
                   when s.tier_override is not null and s.tier_override_until > now() then s.tier_override
                   else s.tier
                 end)
        from public.premier_subscriptions s
       where s.place_id = p_place_id
         and s.status in ('active', 'past_due')
         and (s.current_period_end is null or s.current_period_end > now() - interval '3 days')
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
  'MESITA-6464, MESITA-6465, MESITA-6483: the one writer of places.premier_tier. The higher of the running one-time years (premier_manual_tier) and the live subscription (status active or past_due whose current_period_end is null or less than 3 days past; its operator tier_override while tier_override_until is in the future; reservations grant nothing).';

-- create or replace keeps the grants; restate them so the file stands alone.
revoke all on function public.place_premier_recompute(uuid) from public, anon, authenticated;
grant execute on function public.place_premier_recompute(uuid) to service_role;

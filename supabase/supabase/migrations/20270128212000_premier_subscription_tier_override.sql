-- MESITA-6465 (pricing plan step 2, part 5 of 5): admin-premier-ops' tier
-- override.
--
-- An operator may set the tier a LIVE subscription grants (active or
-- past_due) until a date: when the webhook read the wrong item, or while a
-- Pro → Max swap waits on Stripe. It never grants a level to a place with no
-- paid subscription: a reservation, a scheduled, a canceled or a
-- refunded_duplicate row is refused, so the mark still comes only from a
-- paid plan.
--
--   premier_subscriptions.tier_override        1 Pro · 2 Max, or null
--   premier_subscriptions.tier_override_until  when it stops counting
--       Both null or both set. premier_subscription_sync never touches them,
--       so a resync keeps the override; an override past its date is ignored
--       by place_premier_recompute, and the 5-minute sweep
--       (place_premiers_recompute_due) already reaches every place with a
--       level, so an ended override drops within one run.
--
--   place_premier_recompute(place_id)
--       the live row's tier is its override while tier_override_until is in
--       the future, else its tier. Still the one writer of
--       places.premier_tier.
--
--   premier_subscription_set_override(row_id, tier, until, actor, note)
--       locks the row FOR UPDATE, writes (or clears, tier null) the
--       override, recomputes the place's level and writes the audit row
--       (admin_operator_events, source admin-premier-ops, before and after)
--       in the same transaction.
--
-- Rollback: restore place_premier_recompute from
-- 20270128210100_premier_tier_from_subscriptions.sql, drop
-- premier_subscription_set_override, then
--   alter table public.premier_subscriptions
--     drop constraint premier_subscriptions_tier_override_pair,
--     drop column tier_override, drop column tier_override_until;

alter table public.premier_subscriptions
  add column if not exists tier_override smallint check (tier_override in (1, 2)),
  add column if not exists tier_override_until timestamptz;

alter table public.premier_subscriptions
  drop constraint if exists premier_subscriptions_tier_override_pair;
alter table public.premier_subscriptions
  add constraint premier_subscriptions_tier_override_pair
  check ((tier_override is null) = (tier_override_until is null));

comment on column public.premier_subscriptions.tier_override is
  'MESITA-6465: the tier an operator set on this live subscription (admin-premier-ops set_tier_override), counted by place_premier_recompute while tier_override_until is in the future. Never on a row that is not active or past_due.';
comment on column public.premier_subscriptions.tier_override_until is
  'MESITA-6465: when tier_override stops counting. Set and cleared with tier_override.';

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
  'MESITA-6464, MESITA-6465: the one writer of places.premier_tier. The higher of the running one-time years (premier_manual_tier) and the live subscription (status active or past_due; its operator tier_override while tier_override_until is in the future; reservations grant nothing).';

-- ── The override ──────────────────────────────────────────────────────────
--
-- Answers {outcome, …}:
--   set | cleared   {row_id, place_id, before, after, place_tier}
--   unknown_row     no such row
--   not_live        {status}: only an active or past_due row takes one
--   bad_until       until is not in the future, or more than 366 days out
create or replace function public.premier_subscription_set_override(
  p_row_id uuid,
  p_tier smallint,
  p_until timestamptz,
  p_actor uuid,
  p_note text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v public.premier_subscriptions;
  v_before jsonb;
  v_after jsonb;
  v_level_before smallint;
  v_level smallint;
  v_outcome text;
begin
  if p_tier is not null and p_tier not in (1, 2) then
    raise exception 'premier_subscription_set_override: tier % is not 1 or 2', p_tier using errcode = '22023';
  end if;

  select * into v from public.premier_subscriptions where id = p_row_id for update;
  if not found then
    return jsonb_build_object('outcome', 'unknown_row');
  end if;

  if p_tier is not null then
    if v.status not in ('active', 'past_due') then
      return jsonb_build_object('outcome', 'not_live', 'status', v.status, 'place_id', v.place_id);
    end if;
    if p_until is null or p_until <= now() or p_until > now() + interval '366 days' then
      return jsonb_build_object('outcome', 'bad_until', 'place_id', v.place_id);
    end if;
  end if;

  select premier_tier into v_level_before from public.places where id = v.place_id;
  v_before := jsonb_build_object(
    'status', v.status, 'tier', v.tier,
    'tier_override', v.tier_override, 'tier_override_until', v.tier_override_until,
    'place_tier', v_level_before);

  update public.premier_subscriptions
     set tier_override = p_tier,
         tier_override_until = case when p_tier is null then null else p_until end
   where id = v.id;

  v_level := public.place_premier_recompute(v.place_id);
  v_outcome := case when p_tier is null then 'cleared' else 'set' end;
  v_after := jsonb_build_object(
    'status', v.status, 'tier', v.tier,
    'tier_override', p_tier, 'tier_override_until', case when p_tier is null then null else p_until end,
    'place_tier', v_level);

  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('edit', 'succeeded', v.place_id, p_actor, 'admin-premier-ops', jsonb_build_object(
    'action', 'set_tier_override',
    'row_id', v.id,
    'before', v_before,
    'after', v_after,
    'note', nullif(btrim(coalesce(p_note, '')), '')));

  return jsonb_build_object('outcome', v_outcome, 'row_id', v.id, 'place_id', v.place_id,
    'before', v_before, 'after', v_after, 'place_tier', v_level);
end;
$function$;

comment on function public.premier_subscription_set_override(uuid, smallint, timestamptz, uuid, text) is
  'MESITA-6465: admin-premier-ops set_tier_override. Sets (or clears, tier null) the operator tier override of a live Premier subscription until a date, recomputes the place''s level and writes the admin_operator_events audit row, in one transaction.';

-- create or replace keeps the grants; restate them so the file stands alone.
revoke all on function public.place_premier_recompute(uuid) from public, anon, authenticated;
grant execute on function public.place_premier_recompute(uuid) to service_role;
revoke all on function public.premier_subscription_set_override(uuid, smallint, timestamptz, uuid, text) from public, anon, authenticated;
grant execute on function public.premier_subscription_set_override(uuid, smallint, timestamptz, uuid, text) to service_role;

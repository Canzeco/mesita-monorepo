-- MESITA-6467 — the claim-gated upgrade's funnel (pricing plan step 4).
--
-- Upgrading a place goes through its claim: consumer-premier-upgrade-start
-- mints a flow (upgrade_started), the claim EFs carry it (claim_started,
-- claim_verified), the Premier doors open the Checkout (checkout_started) and
-- the subscription turning active writes upgrade_paid. One row per flow per
-- step, in the funnel_events table MESITA-6390 made; funnel_step() stays the
-- one writer.
--
--   1. funnel_events: the upgrade steps are the five named, nothing else.
--   2. upgrade_flow_check(flow, user, place): may this user carry this flow
--      for this place? ok · not_yours · unknown_flow · wrong_place. Read-only:
--      the Premier doors ask it before storing the flow on a reservation.
--   3. upgrade_funnel_step(flow, user, step, place): one later step of an
--      upgrade flow, refused (nothing written) unless the check is ok.
--   4. upgrade_claim_verified(user, place): the caller now owns the place, so
--      the newest of their upgrade flows on it that started a claim and was not
--      verified yet gets claim_verified. No such flow: nothing written (a claim
--      with no flow writes no row).
--   5. premier_subscriptions.funnel_flow_id, and a trigger: the row's move from
--      a reservation (pending_checkout, unknown) to active writes upgrade_paid
--      on that flow, whichever runner moved it (the webhook or the cron net).
--      A failed step never fails the move.

-- ── 1. The steps ───────────────────────────────────────────────────────────

alter table public.funnel_events
  drop constraint if exists funnel_events_upgrade_step_check;
alter table public.funnel_events
  add constraint funnel_events_upgrade_step_check check (
    funnel <> 'upgrade'
    or step in ('upgrade_started', 'claim_started', 'claim_verified', 'checkout_started', 'upgrade_paid')
  );

-- ── 2. May this user carry this flow for this place? ───────────────────────

create or replace function public.upgrade_flow_check(
  p_flow_id  uuid,
  p_user_id  uuid,
  p_place_id uuid
)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select case
    when p_flow_id is null or p_user_id is null then 'invalid'
    when exists (select 1 from public.funnel_events e
                  where e.funnel = 'upgrade' and e.flow_id = p_flow_id
                    and e.user_id is distinct from p_user_id) then 'not_yours'
    when not exists (select 1 from public.funnel_events e
                      where e.funnel = 'upgrade' and e.flow_id = p_flow_id
                        and e.step = 'upgrade_started') then 'unknown_flow'
    when p_place_id is not null and exists (select 1 from public.funnel_events e
                  where e.funnel = 'upgrade' and e.flow_id = p_flow_id
                    and e.step = 'upgrade_started'
                    and e.place_id is distinct from p_place_id) then 'wrong_place'
    else 'ok'
  end;
$function$;

comment on function public.upgrade_flow_check(uuid, uuid, uuid) is
  'MESITA-6467: ok when the upgrade flow was minted (upgrade_started) for this user on this place; else not_yours · unknown_flow · wrong_place · invalid. Read-only.';

revoke all on function public.upgrade_flow_check(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.upgrade_flow_check(uuid, uuid, uuid) to service_role;

-- ── 3. One later step of an upgrade flow ───────────────────────────────────

create or replace function public.upgrade_funnel_step(
  p_flow_id  uuid,
  p_user_id  uuid,
  p_step     text,
  p_place_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_check text;
begin
  if p_step not in ('claim_started', 'claim_verified', 'checkout_started', 'upgrade_paid') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  v_check := public.upgrade_flow_check(p_flow_id, p_user_id, p_place_id);
  if v_check <> 'ok' then
    return jsonb_build_object('ok', false, 'code', v_check);
  end if;
  return public.funnel_step('upgrade', p_flow_id, p_user_id, p_step, p_place_id, null);
end;
$function$;

comment on function public.upgrade_funnel_step(uuid, uuid, text, uuid) is
  'MESITA-6467: one later step of an upgrade flow through funnel_step, written only when upgrade_flow_check is ok (the flow is the caller''s own, on this place).';

revoke all on function public.upgrade_funnel_step(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.upgrade_funnel_step(uuid, uuid, text, uuid) to service_role;

-- ── 4. The claim was verified ──────────────────────────────────────────────

create or replace function public.upgrade_claim_verified(
  p_user_id  uuid,
  p_place_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_flow uuid;
begin
  if p_user_id is null or p_place_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  -- Only an owner's claim counts: an approval that made the guest an editor
  -- (the place already had an owner) verifies nothing for an upgrade.
  if not exists (
    select 1 from public.place_members m
     where m.place_id = p_place_id and m.consumer_id = p_user_id
       and m.role = 'owner' and m.revoked_at is null and m.expires_at > now()
  ) then
    return jsonb_build_object('ok', true, 'code', 'not_owner');
  end if;

  select s.flow_id into v_flow
    from public.funnel_events s
   where s.funnel = 'upgrade' and s.step = 'claim_started'
     and s.user_id = p_user_id and s.place_id = p_place_id
     and not exists (select 1 from public.funnel_events v
                      where v.funnel = 'upgrade' and v.flow_id = s.flow_id and v.step = 'claim_verified')
   order by s.created_at desc, s.id desc
   limit 1;

  if v_flow is null then
    return jsonb_build_object('ok', true, 'code', 'no_flow');
  end if;
  return public.upgrade_funnel_step(v_flow, p_user_id, 'claim_verified', p_place_id)
    || jsonb_build_object('flow_id', v_flow);
end;
$function$;

comment on function public.upgrade_claim_verified(uuid, uuid) is
  'MESITA-6467: the caller owns the place now; the newest of their upgrade flows on it with claim_started and no claim_verified gets claim_verified. Answers {ok, code, flow_id?}; not_owner / no_flow write nothing.';

revoke all on function public.upgrade_claim_verified(uuid, uuid) from public, anon, authenticated;
grant execute on function public.upgrade_claim_verified(uuid, uuid) to service_role;

-- ── 5. Paid ────────────────────────────────────────────────────────────────

alter table public.premier_subscriptions
  add column if not exists funnel_flow_id uuid;

comment on column public.premier_subscriptions.funnel_flow_id is
  'MESITA-6467: the upgrade flow (funnel_events, funnel upgrade) this reservation belongs to, set by the door only when upgrade_flow_check said ok; the move to active writes upgrade_paid on it.';

create or replace function internal.premier_subscription_upgrade_paid()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if new.funnel_flow_id is not null and new.payer_id is not null
     and new.status = 'active' and old.status in ('pending_checkout', 'unknown') then
    begin
      perform public.upgrade_funnel_step(new.funnel_flow_id, new.payer_id, 'upgrade_paid', new.place_id);
    exception when others then
      -- Analytics never fail a payment's state.
      raise warning 'upgrade_paid step failed for %: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end;
$function$;

revoke all on function internal.premier_subscription_upgrade_paid() from public, anon, authenticated;

drop trigger if exists premier_subscriptions_upgrade_paid on public.premier_subscriptions;
create trigger premier_subscriptions_upgrade_paid
  after update of status on public.premier_subscriptions
  for each row execute function internal.premier_subscription_upgrade_paid();

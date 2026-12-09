-- MESITA-6482 — the seven-day Premier reminder also covers an owner's
-- scheduled take-over: its first charge falls on the payer's period end, and
-- its payer (the owner who scheduled it) is told seven days before, so they
-- can still cancel it from Me › Plan before anything is charged.
--
-- premier_renewal_remind accepted only `active` rows; it now accepts
-- `scheduled` too, with every other check unchanged (renewal on, the same
-- current_period_end, a real consumer, one reminder per subscription and
-- period end). Grants unchanged: service role only.
--
-- Idempotent (create or replace). No data changes. Rollback: re-run the
-- function from 20270128244000_premier_renewal_reminders.sql.

create or replace function public.premier_renewal_remind(
  p_subscription_id uuid,
  p_period_end timestamptz,
  p_consumer_id uuid,
  p_role text,
  p_amount_cents integer,
  p_currency text
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  s public.premier_subscriptions;
  v_reminder uuid;
  v_id uuid;
begin
  select * into s from public.premier_subscriptions where id = p_subscription_id;
  if not found or s.status not in ('active', 'scheduled') or s.cancel_at_period_end
     or s.current_period_end is distinct from p_period_end
     or p_role not in ('payer', 'owner')
     or p_amount_cents is null or p_amount_cents <= 0
     or not exists (select 1 from public.consumers c where c.id = p_consumer_id) then
    return null;
  end if;

  -- The "never twice": the reminder row first. A second run finds it.
  insert into public.premier_renewal_reminders (subscription_id, current_period_end, role)
  values (s.id, p_period_end, p_role)
  on conflict on constraint premier_renewal_reminders_once do nothing
  returning id into v_reminder;
  if v_reminder is null then return null; end if;

  insert into public.consumer_notifications (consumer_id, kind, payload)
  select p_consumer_id, 'premier_renewal',
         jsonb_strip_nulls(jsonb_build_object(
           'key', s.id::text,
           'subscription_id', s.id,
           'place_id', s.place_id,
           'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pp.photos[1], ''),
           'tier', s.tier,
           'renews_at', p_period_end,
           'amount_cents', p_amount_cents,
           'currency', upper(p_currency),
           'role', p_role))
    from (select 1) one
    left join public.places pp on pp.id = s.place_id
  returning id into v_id;

  update public.premier_renewal_reminders set notification_id = v_id where id = v_reminder;
  return v_id;
end;
$function$;

revoke all on function public.premier_renewal_remind(uuid, timestamptz, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.premier_renewal_remind(uuid, timestamptz, uuid, text, integer, text) to service_role;

comment on function public.premier_renewal_remind(uuid, timestamptz, uuid, text, integer, text) is
  'MESITA-6471, MESITA-6482: the seven-day renewal reminder of one Premier subscription period. Only for an active row, or a scheduled take-over (its first charge), that renews (cancel_at_period_end false) whose current_period_end is p_period_end. Writes premier_renewal_reminders first (unique per subscription and period end) and then the guest''s premier_renewal notification, in one transaction; answers the notification id, or null when it was already written or the row does not qualify. Service role only.';

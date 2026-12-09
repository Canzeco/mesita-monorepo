-- MESITA-6471 (pricing plan step 9) — seven days before a Premier year
-- renews, whoever controls its renewal is told once: the payer before a
-- claim, the place's owner after. One Me › Notifications row and one push,
-- with the date and the price.
--
--   premier_renewal_reminders      one row per (subscription, period end):
--                                  the unique key is the "never twice". It is
--                                  written before the notification row and the
--                                  push, in one transaction with the row, so a
--                                  rerun of the daily cron, or two runs at
--                                  once, write and push nothing more.
--   consumer_notifications.kind    + 'premier_renewal'
--   premier_renewal_remind(...)    the one writer of both: the reminder row
--                                  first (on conflict, nothing, answers null),
--                                  then the guest's notification, whose id it
--                                  answers for the push.
--   pg_cron remind-premier-renewals  daily at 16:00 UTC (10:00 in Mexico
--                                  City) → the Edge Function
--                                  cron-premier-renewal-reminders.
--
-- The Edge Function is behind the premier_subscriptions flag (off): off, it
-- answers skipped and reads nothing, and no row exists to remind anyway.
-- The table has no foreign key to consumers (the recipient is the
-- notification's consumer), so closing an account deletes the notification
-- and leaves the reminder row, which names nobody, as the "already sent".
--
-- Additive and idempotent: a new table, a wider kind check, one new function,
-- one cron job. No data changes.
--
-- KILL SWITCH: select cron.unschedule('remind-premier-renewals');

-- ── 1. The reminders ─────────────────────────────────────────────────────────
create table if not exists public.premier_renewal_reminders (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.premier_subscriptions (id) on delete cascade,
  current_period_end timestamptz not null,
  role text not null check (role in ('payer', 'owner')),
  notification_id uuid references public.consumer_notifications (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint premier_renewal_reminders_once unique (subscription_id, current_period_end)
);

alter table public.premier_renewal_reminders enable row level security;
revoke all on table public.premier_renewal_reminders from public, anon, authenticated;
grant select, insert, update, delete on table public.premier_renewal_reminders to service_role;

comment on table public.premier_renewal_reminders is
  'MESITA-6471: one row per Premier subscription and period end whose seven-day renewal reminder was written (premier_renewal_remind). Unique (subscription_id, current_period_end): written before the push, so a rerun sends nothing. role = who was told (payer before a claim, owner after); notification_id = the Me › Notifications row. EF-only (RLS, no policies).';

-- ── 2. The kind ──────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid', 'premier_renewal'));

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes; MESITA-5757), bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809) and premier_renewal (a Premier year renews in seven days; payload key = subscription id, subscription_id, place_id, place_name, place_photo_url, tier, renews_at, amount_cents, currency, role = payer | owner; MESITA-6471). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 3. The writer ────────────────────────────────────────────────────────────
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
  if not found or s.status <> 'active' or s.cancel_at_period_end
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
  'MESITA-6471: the seven-day renewal reminder of one Premier subscription period. Only for an active row that renews (cancel_at_period_end false) whose current_period_end is p_period_end. Writes premier_renewal_reminders first (unique per subscription and period end) and then the guest''s premier_renewal notification, in one transaction; answers the notification id, or null when it was already written or the row does not qualify. Service role only.';

-- ── 4. The daily job ─────────────────────────────────────────────────────────
select cron.unschedule('remind-premier-renewals')
where exists (select 1 from cron.job where jobname = 'remind-premier-renewals');

select cron.schedule(
  'remind-premier-renewals',
  '0 16 * * *',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-premier-renewal-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'remind-premier-renewals' and schedule = '0 16 * * *' and active) then
    raise exception 'MESITA-6471: the remind-premier-renewals cron job is missing after apply';
  end if;
end $$;

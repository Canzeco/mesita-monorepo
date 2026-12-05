-- MESITA-5855 — each sign-in code's delivery outcome, countable from our side.
--
--   sign_in_sms_deliveries   one row per sign-in text Twilio accepted:
--                            its Twilio id (a Messaging SM… or a Verify VE…),
--                            which sender sent it, the country calling code
--                            of the number (never the number), and the last
--                            status Twilio reported.
--   sign_in_sms_delivery_status(sid, status, error)
--                            moves a row's status forward; a late "sent"
--                            never overwrites "delivered". Answers whether a
--                            row changed.
--
-- Written by webhook-auth-sms-send (the row, at send time) and
-- webhook-twilio-sms-status (the status, as Twilio reports it). EF-only:
-- RLS on, no policy, no client grant. Count it with
--   select country_code, sender, status, count(*)
--     from public.sign_in_sms_deliveries group by 1, 2, 3;
--
-- Additive and idempotent: one new table, one new function.

create table if not exists public.sign_in_sms_deliveries (
  sid text primary key check (sid ~ '^(SM|MM|VE)[0-9a-f]{32}$'),
  sender text not null check (sender in ('messaging', 'verify')),
  country_code text not null check (country_code ~ '^[0-9]{1,3}$'),
  status text not null default 'accepted'
    check (status in ('accepted', 'queued', 'sending', 'sent', 'delivered', 'undelivered', 'failed')),
  error_code text check (error_code is null or error_code ~ '^[0-9]{1,6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sign_in_sms_deliveries_created_idx
  on public.sign_in_sms_deliveries (created_at desc);

alter table public.sign_in_sms_deliveries enable row level security;
revoke all on table public.sign_in_sms_deliveries from public, anon, authenticated;
grant all on table public.sign_in_sms_deliveries to service_role;

comment on table public.sign_in_sms_deliveries is
  'MESITA-5855 One row per sign-in text Twilio accepted: its SID, the sender (messaging | verify), the number''s country calling code (never the number) and Twilio''s last delivery status. Written by webhook-auth-sms-send and webhook-twilio-sms-status. EF-only.';

-- ━━━ The status, forward only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Twilio's callbacks can arrive out of order: a status only replaces one of
-- the same or an earlier step. delivered, undelivered and failed are final
-- and share the last step.
create or replace function public.sign_in_sms_delivery_status(p_sid text, p_status text, p_error text)
returns boolean
language sql
security definer
set search_path = public
as $function$
  with step(status, n) as (
    values ('accepted', 0), ('queued', 1), ('sending', 2), ('sent', 3),
           ('delivered', 4), ('undelivered', 4), ('failed', 4)
  ),
  moved as (
    update public.sign_in_sms_deliveries d
       set status = p_status,
           error_code = coalesce(p_error, d.error_code),
           updated_at = now()
      from step new_step, step old_step
     where d.sid = p_sid
       and new_step.status = p_status
       and old_step.status = d.status
       and new_step.n >= old_step.n
    returning 1
  )
  select exists (select 1 from moved);
$function$;

revoke all on function public.sign_in_sms_delivery_status(text, text, text) from public, anon, authenticated;
grant execute on function public.sign_in_sms_delivery_status(text, text, text) to service_role;

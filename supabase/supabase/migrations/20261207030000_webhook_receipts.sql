-- MESITA-5565 — what a webhook door did with what knocked.
--
-- webhook-elevenlabs-post-call answers 503 with no secret and 400 on a bad
-- signature, and until now only a log line (kept about three days) said so.
-- Admin › API health needs three facts it could not read: is the door
-- accepting signed events, when did it last accept one, and was anything
-- refused in the last day.
--
-- One counter row per webhook × outcome × hour, so the table cannot be grown
-- by someone knocking: an unauthenticated flood adds to a count, never rows.
-- Rows older than 30 days are dropped by the same call that writes.
-- EF-only: RLS on, no policy, client roles hold nothing.

create table if not exists public.webhook_receipts (
  webhook text not null check (webhook ~ '^[a-z0-9-]{1,80}$'),
  outcome text not null check (outcome ~ '^[a-z_]{1,40}$'),
  hour timestamptz not null,
  count integer not null default 1 check (count > 0),
  last_at timestamptz not null default now(),
  primary key (webhook, outcome, hour)
);

comment on table public.webhook_receipts is
  'MESITA-5565: per webhook function, outcome (accepted, bad_signature, …) and hour: how many requests, and the last one. EF-only.';

alter table public.webhook_receipts enable row level security;
revoke all on table public.webhook_receipts from public, anon, authenticated;
grant all on table public.webhook_receipts to service_role;

create or replace function public.webhook_receipt_record(p_webhook text, p_outcome text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  insert into public.webhook_receipts as r (webhook, outcome, hour)
  values (p_webhook, p_outcome, date_trunc('hour', now()))
  on conflict (webhook, outcome, hour)
  do update set count = r.count + 1, last_at = now();

  delete from public.webhook_receipts
   where webhook = p_webhook and hour < now() - interval '30 days';
end;
$function$;

comment on function public.webhook_receipt_record(text, text) is
  'MESITA-5565: count one request a webhook function accepted or refused. Called by the function itself.';

revoke all on function public.webhook_receipt_record(text, text) from public, anon, authenticated;
grant execute on function public.webhook_receipt_record(text, text) to service_role;

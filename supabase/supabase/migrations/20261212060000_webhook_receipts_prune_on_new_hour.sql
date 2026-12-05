-- MESITA-5620 — webhook receipts are pruned once an hour, not on every knock.
--
-- webhook_receipt_record (MESITA-5565) deleted the webhook's rows older than
-- 30 days on every call, so each request to a public door, signed or not,
-- cost an insert-or-update and a delete. The delete now runs only when the
-- call created a new row: the first request of an outcome in an hour. A
-- flood of refused requests is then one counter update each and nothing else.
--
-- Same name, arguments, owner and grants: `create or replace` keeps them.

create or replace function public.webhook_receipt_record(p_webhook text, p_outcome text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_new_row boolean;
begin
  insert into public.webhook_receipts as r (webhook, outcome, hour)
  values (p_webhook, p_outcome, date_trunc('hour', now()))
  on conflict (webhook, outcome, hour)
  do update set count = r.count + 1, last_at = now()
  -- xmax is 0 on a row this statement inserted, and set on one it updated.
  returning (r.xmax = 0) into v_new_row;

  if v_new_row then
    delete from public.webhook_receipts
     where webhook = p_webhook and hour < now() - interval '30 days';
  end if;
end;
$function$;

comment on function public.webhook_receipt_record(text, text) is
  'MESITA-5565: count one request a webhook function accepted or refused. Called by the function itself. Rows older than 30 days are dropped when a new hour row is created (MESITA-5620).';

revoke all on function public.webhook_receipt_record(text, text) from public, anon, authenticated;
grant execute on function public.webhook_receipt_record(text, text) to service_role;

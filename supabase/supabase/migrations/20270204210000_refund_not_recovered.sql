-- MESITA-7180: the money could not be recovered, and Mesita says so. Mesita
-- does not pay it in the restaurant's place.
--
-- It is a fact on an account in collection, not another status: the debt is
-- still owed, the owner and the guarantor can still pay it, and a payment that
-- arrives later moves the account and its refunds on as usual.
--
--   commerce_accounts.not_recovered_at   when staff said it; null as soon as
--                                        the account leaves in_collection
--   commerce_collection_move             not_recovered, beside send and
--                                        take_back (which undoes it)
--   commerce_collection_state, commerce_refund_facts   answer it
--   a notice, refund_not_recovered, once per refund that was not sent
--
-- EF-only, additive. Dark behind `commerce_terminate`.
--
-- Rollback: drop the two triggers, their functions and the column; re-run
--           commerce_collection_move and commerce_collection_state of
--           20270203400000 and commerce_refund_facts of 20270203500000; put
--           the two kind checks and the notice index back without the new kind.

-- ── 1. The fact ────────────────────────────────────────────────────────────

alter table public.commerce_accounts add column not_recovered_at timestamptz;
alter table public.commerce_accounts
  add constraint commerce_accounts_not_recovered_check check (not_recovered_at is null or status = 'in_collection');
comment on column public.commerce_accounts.not_recovered_at is
  'MESITA-7180: when staff said the debt could not be recovered. Only while in_collection; it is still owed and can still be paid.';

-- Paid, taken back or settled: it no longer holds, whoever moved the account.
create or replace function internal.commerce_accounts_not_recovered()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  new.not_recovered_at := null;
  return new;
end;
$function$;
revoke all on function internal.commerce_accounts_not_recovered() from public, anon, authenticated;
create trigger commerce_accounts_not_recovered
  before update on public.commerce_accounts
  for each row
  when (new.not_recovered_at is not null and new.status <> 'in_collection')
  execute function internal.commerce_accounts_not_recovered();

-- ── 2. Staff say it ────────────────────────────────────────────────────────

alter table public.commerce_collection_events drop constraint commerce_collection_events_kind_check;
alter table public.commerce_collection_events add constraint commerce_collection_events_kind_check
  check (kind in ('sent', 'taken_back', 'not_recovered', 'case_file'));
comment on table public.commerce_collection_events is
  'MESITA-7130: an ended Commerce account''s collection history: sent to an agency or law firm, taken back, could not be recovered (MESITA-7180), case file downloaded. Append-only, written by commerce_collection_move and commerce_case_file. EF-only.';

create or replace function public.commerce_collection_move(
  p_place_id uuid, p_commerce_account_id uuid, p_action text, p_agency text, p_note text, p_by uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_agency text := nullif(btrim(coalesce(p_agency, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_from text := case p_action when 'send' then 'payment_due' when 'take_back' then 'in_collection' when 'not_recovered' then 'in_collection' end;
  v_to text := case p_action when 'send' then 'in_collection' when 'take_back' then 'payment_due' when 'not_recovered' then 'in_collection' end;
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  if p_place_id is null or p_commerce_account_id is null or p_by is null or v_from is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_action = 'send' and (v_agency is null or length(v_agency) > 200) then
    return jsonb_build_object('ok', false, 'code', 'agency_required');
  end if;
  if v_note is null or length(v_note) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The place's money lock: a payment that lands at this moment comes first
  -- or after, never in between.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status <> v_from then
    return jsonb_build_object('ok', false, 'code', case p_action when 'send' then 'not_payment_due' else 'not_in_collection' end, 'status', a.status);
  end if;
  if p_action = 'not_recovered' then
    if a.not_recovered_at is not null then
      return jsonb_build_object('ok', false, 'code', 'already_not_recovered', 'status', a.status);
    end if;
    -- Money of this debt is with Mesita and staff have not decided about it.
    if exists (select 1 from public.commerce_debt_payments d where d.commerce_account_id = a.id and d.status = 'needs_review') then
      return jsonb_build_object('ok', false, 'code', 'payment_in_review', 'status', a.status);
    end if;
  end if;
  update public.commerce_accounts
     set status = v_to, not_recovered_at = case when p_action = 'not_recovered' then now() end
   where id = a.id;
  insert into public.commerce_collection_events (commerce_account_id, kind, agency, note, by_id, by_email)
  values (a.id, case p_action when 'send' then 'sent' when 'take_back' then 'taken_back' else 'not_recovered' end,
          case when p_action = 'send' then v_agency end, v_note, p_by, (select u.email from auth.users u where u.id = p_by));
  raise log '[commerce-collection] %', jsonb_build_object('commerce_account_id', a.id, 'action', p_action, 'status', v_to, 'by', p_by);
  return jsonb_build_object('ok', true, 'status', v_to);
end;
$function$;
comment on function public.commerce_collection_move(uuid, uuid, text, text, text, uuid) is
  'MESITA-7130: send (payment_due to in_collection, with the agency''s name), take_back (in_collection to payment_due) or not_recovered (MESITA-7180: stays in_collection, and its guests are told Mesita could not recover the money). A note every time. Codes: not_available (the flag), bad_request, agency_required, note_required, no_account, not_payment_due, not_in_collection, already_not_recovered, payment_in_review. Caller: admin-commerce-collection, super admins.';

create or replace function public.commerce_collection_state(p_place_id uuid, p_commerce_account_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  return jsonb_build_object('ok', true, 'status', a.status, 'not_recovered_at', a.not_recovered_at,
    'has_guarantor', exists (select 1 from internal.commerce_account_guarantor(a.id)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'agency', e.agency, 'note', e.note,
                                                            'by_email', e.by_email, 'at', e.created_at) order by e.created_at, e.id), '[]'::jsonb)
                 from public.commerce_collection_events e where e.commerce_account_id = a.id),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('sent_to', n.sent_to, 'how', n.how, 'sent_on', n.sent_on, 'note', n.note,
                                                             'by_email', n.by_email, 'at', n.created_at) order by n.sent_on, n.created_at, n.id), '[]'::jsonb)
                  from public.commerce_account_notices n where n.commerce_account_id = a.id));
end;
$function$;

-- ── 3. The refunds read it ─────────────────────────────────────────────────

-- One more column, so the function is made again.
drop function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer);
create function public.commerce_refund_facts(
  p_livemode boolean,
  p_consumer_id uuid default null,
  p_refund_id uuid default null,
  p_limit integer default 500,
  p_offset integer default 0
)
 returns table (
   refund_id uuid,
   consumer_id uuid,
   commerce_account_id uuid,
   place_id uuid,
   amount_cents bigint,
   currency text,
   ended_at timestamptz,
   account_status text,
   not_recovered_at timestamptz,
   place_paid_at timestamptz,
   available_on timestamptz,
   payee jsonb,
   payout jsonb
 )
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select r.id, r.consumer_id, r.commerce_account_id, a.place_id, r.amount_cents, r.currency,
         a.terminated_at, a.status, a.not_recovered_at, d.paid_at, d.available_on,
         case when y.id is not null then jsonb_build_object('ready', y.ready, 'stripe_payout_method_id', y.stripe_payout_method_id) end,
         case when p.id is not null then to_jsonb(p) end
    from public.commerce_refunds r
    join public.commerce_accounts a on a.id = r.commerce_account_id
    -- At most one counts: commerce_debt_payments_one_live.
    left join public.commerce_debt_payments d on d.commerce_account_id = a.id and d.status in ('clearing', 'settled')
    left join public.payees y on y.consumer_id = r.consumer_id and y.livemode = r.livemode
    left join public.payouts p on p.id = r.payout_id
   where r.livemode = p_livemode and r.amount_cents > 0
     and (p_consumer_id is null or r.consumer_id = p_consumer_id)
     and (p_refund_id is null or r.id = p_refund_id)
   order by a.terminated_at desc, r.id
   limit least(greatest(coalesce(p_limit, 500), 1), 1000) offset greatest(coalesce(p_offset, 0), 0);
$function$;
revoke all on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) to service_role;
comment on function public.commerce_refund_facts(boolean, uuid, uuid, integer, integer) is
  'MESITA-7131: every refund above zero in one Stripe mode (of one guest, or one refund), with what its state is worked out from: its account''s status and whether staff said the debt could not be recovered (MESITA-7180), the payment that counts, the guest''s payee and the last payout. The state is refundState (_shared/refunds/refund.ts), never stored. Newest end first. consumer_id null: the sender of an unclaimed gift is gone.';

-- ── 4. The notice ──────────────────────────────────────────────────────────

-- The list as it stands plus one, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
begin
  if coalesce(v_def, '') not like '%''refund_funded''::text%' then
    raise exception 'MESITA-7180: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check '
    || replace(v_def, '''refund_funded''::text', '''refund_funded''::text, ''refund_not_recovered''::text');
end
$kinds$;

drop index public.consumer_notifications_refund_key;
create unique index consumer_notifications_refund_key
  on public.consumer_notifications (consumer_id, kind, (payload ->> 'key'))
  where kind in ('refund_funded', 'refund_not_recovered', 'refund_paid', 'refund_returned', 'bank_changed');
comment on index public.consumer_notifications_refund_key is
  'MESITA-7131: each refund notice is told once: the restaurant paid, or the money could not be recovered (key: the refund), the money was paid or came back (key: the payout), the bank account changed (key: the payee and the moment).';

create or replace function internal.commerce_accounts_not_recovered_notices()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- One already on its way or paid is not lost.
  perform internal.refund_notice('refund_not_recovered', r.id, r.id::text)
     from public.commerce_refunds r
    where r.commerce_account_id = new.id and r.consumer_id is not null and r.amount_cents > 0
      and not internal.commerce_refund_sent(r.payout_id);
  return null;
end;
$function$;
revoke all on function internal.commerce_accounts_not_recovered_notices() from public, anon, authenticated;
create trigger commerce_accounts_not_recovered_notices
  after update on public.commerce_accounts
  for each row
  when (old.not_recovered_at is null and new.not_recovered_at is not null)
  execute function internal.commerce_accounts_not_recovered_notices();

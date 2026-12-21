-- MESITA-7598 (B5): tell the guests who asked for bids, once. Pato,
-- 2026-12-21: "return bids system" — bids open for the MVP, and the guests who
-- pressed "Tell me when it's ready" (bid_interest, MESITA-7224) hear it first.
--
-- Built, not run: admin-bid-interest-notify calls bid_interest_tell, and it
-- runs only when an admin calls it with the `bids` flag on (B9's moment).
--
--   · bid_interest.told_at: when the guest was told. A row with one is never
--     told again, so a second run writes nothing and sends nothing.
--   · consumer_notifications.kind + 'bids_open': the Me › Notifications row,
--     at most one per guest (consumer_notifications_bids_open_key).
--   · bid_interest_tell(p_limit): up to p_limit guests not yet told, each
--     locked (skip locked, so two runs together never tell one guest twice):
--     writes their bids_open row, stamps told_at, and returns the rows for the
--     push. Service role only.
--
-- Additive: one nullable column, one more kind, one index, one function.

alter table public.bid_interest add column if not exists told_at timestamptz;

comment on column public.bid_interest.told_at is
  'MESITA-7598: when this guest was told bids are open (a bids_open row in Me › Notifications, and its push). Null until then; a told guest is never told again.';

-- The list as it stands plus one, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
begin
  if coalesce(v_def, '') like '%''bids_open''::text%' then
    return;
  end if;
  if coalesce(v_def, '') not like '%''bank_changed''::text%' then
    raise exception 'MESITA-7598: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check '
    || replace(v_def, '''bank_changed''::text', '''bank_changed''::text, ''bids_open''::text');
end
$kinds$;

create unique index if not exists consumer_notifications_bids_open_key
  on public.consumer_notifications (consumer_id)
  where kind = 'bids_open';
comment on index public.consumer_notifications_bids_open_key is
  'MESITA-7598: a guest is told bids are open once.';

create or replace function public.bid_interest_tell(p_limit integer)
returns table (notification_id uuid, guest_id uuid)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 0), 0), 500);
  r record;
  v_id uuid;
begin
  for r in
    select i.consumer_id
      from public.bid_interest i
     where i.told_at is null
     order by i.created_at, i.consumer_id
     limit v_limit
     for update skip locked
  loop
    insert into public.consumer_notifications as cn (consumer_id, kind, payload)
    values (r.consumer_id, 'bids_open', jsonb_build_object('key', r.consumer_id::text))
    on conflict (consumer_id) where kind = 'bids_open' do nothing
    returning cn.id into v_id;

    update public.bid_interest set told_at = now() where bid_interest.consumer_id = r.consumer_id;

    -- A row that was already there (written by hand, or a run that died
    -- after the insert) is not returned: its guest was told.
    if v_id is not null then
      notification_id := v_id;
      guest_id := r.consumer_id;
      return next;
    end if;
    v_id := null;
  end loop;
end
$function$;

comment on function public.bid_interest_tell(integer) is
  'MESITA-7598: tells up to p_limit (at most 500) guests of bid_interest not yet told: one bids_open row each, told_at stamped, the new rows returned for their push. A told guest is never returned again. Service role only (admin-bid-interest-notify).';

revoke all on function public.bid_interest_tell(integer) from public, anon, authenticated;
grant execute on function public.bid_interest_tell(integer) to service_role;

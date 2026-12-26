-- MESITA-7885: public.consumer_notifications loses what the Premier
-- subscription left behind: the partial unique index
-- consumer_notifications_premier_notice_key, the four Premier kinds in
-- consumer_notifications_kind_check, and their lines in the table comment.
--
-- 20270205220000_premier_subscriptions_schema_drop.sql dropped the writers
-- (premier_subscription_notice, premier_take_over_notice, premier_renewal_remind)
-- and consumer_notifications_premier_take_over_key; this index and the kinds
-- stayed.
--
-- Production, read-only, 2026-12-25:
--   * the table holds 11 rows, every one kind 'reservation' (155 648 bytes
--     with its indexes): no row of a removed kind, so nothing is deleted or
--     rewritten and the new CHECK validates over 11 rows;
--   * consumer_notifications_premier_notice_key: idx_scan 0, 8 192 bytes (an
--     empty partial index);
--   * no function body in any non-system schema, no view or materialized view,
--     no policy, no trigger definition, no column default, no cron command and
--     no other constraint or index names premier_renewal, premier_renewal_failed,
--     premier_ended or premier_take_over (the cron jobs recompute-premier and
--     sync-premier are the one-time years' and name no notification kind).
-- main: no .ts, .tsx or .sql outside migrations names the four kinds, the index
-- or the constraint; CONSUMER_NOTIFICATION_KINDS
-- (_shared/reservations/reservation-notification.ts) carries no Premier kind,
-- so consumer-notifications-list never selects one. The index is partial on
-- the two Premier kinds: it can only serve a statement that filters on them,
-- and there is none.
-- Deployed and retired (55 consumer-web-* bundles of 2026-12-03 and
-- admin-places-suggest), every bundle downloaded and searched: none names a
-- Premier kind; their one insert into the table is kind 'reservation', and
-- consumer-web-list-pay-notifications reads by a kinds list with no Premier
-- kind.
--
-- Locks: both statements take ACCESS EXCLUSIVE on an 11-row table for the
-- length of a catalog change and an 11-row scan.
--
-- Rollback (a follow-up migration; no row uses the removed kinds), the
-- definitions as production held them before this migration:
--   alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
--   alter table public.consumer_notifications add constraint consumer_notifications_kind_check
--     CHECK ((kind = ANY (ARRAY['reservation'::text, 'booking'::text, 'credit_ready'::text, 'ticket_ended'::text, 'credit_arrived'::text, 'bill_paid'::text, 'premier_renewal'::text, 'premier_renewal_failed'::text, 'premier_ended'::text, 'premier_take_over'::text, 'bid_ended'::text, 'credit_locked'::text, 'commerce_ended'::text, 'guarantor_debt'::text, 'refund_funded'::text, 'refund_not_recovered'::text, 'refund_paid'::text, 'refund_returned'::text, 'bank_changed'::text, 'bids_open'::text, 'place_reported'::text])));
--   CREATE UNIQUE INDEX consumer_notifications_premier_notice_key ON public.consumer_notifications USING btree (((payload ->> 'key'::text))) WHERE (kind = ANY (ARRAY['premier_renewal_failed'::text, 'premier_ended'::text]));
--   and the table comment as 20270131210000_bid_guest_pushes.sql wrote it.

drop index if exists public.consumer_notifications_premier_notice_key;

-- The list as it stands minus the four, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
  v_new text;
  v_rows bigint;
begin
  if coalesce(v_def, '') not like '%''premier_%' then
    return;
  end if;
  select count(*) into v_rows from public.consumer_notifications
   where kind in ('premier_renewal', 'premier_renewal_failed', 'premier_ended', 'premier_take_over');
  if v_rows > 0 then
    raise exception 'MESITA-7885: % consumer_notifications row(s) hold a Premier kind; nothing is deleted here', v_rows;
  end if;
  v_new := replace(replace(replace(replace(v_def,
    '''premier_renewal''::text, ', ''),
    '''premier_renewal_failed''::text, ', ''),
    '''premier_ended''::text, ', ''),
    '''premier_take_over''::text, ', '');
  if v_new like '%''premier_%' then
    raise exception 'MESITA-7885: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check ' || v_new;
end
$kinds$;

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes, and bid_id when the purchase is a won bid''s; MESITA-5757, MESITA-6767), bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809) and bid_ended (the guest''s bid closed unwon: outcome failed, the card declined at a place''s Accept, or expired, no place accepted; payload key = bid id, bid_id, outcome, place_id, place_name, place_photo_url (failed only: the place that tried), amount_cents, currency, livemode, ended_at; MESITA-6767). The full list is consumer_notifications_kind_check. EF-only (RLS, no policies). Client roles: no privileges.';

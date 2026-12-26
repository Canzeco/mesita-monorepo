-- MESITA-7878: public.consumer_push_sends.reservation_id and .outcome go.
--
-- 20261216093000_consumer_push_send_claim.sql keyed a send by its reservation
-- and outcome, through consumer_push_send_claim(uuid, uuid, text).
-- 20270126091500_consumer_push_event_claim.sql superseded both columns with
-- subject_id and event_type (MESITA-5723), and the old claim was dropped
-- (MESITA-7273). Their own column comments said: "dropped once no deployed
-- function writes it".
--
-- Production, read-only, 2026-12-25:
--   * the table holds 0 rows, so 0 non-null reservation_id and 0 non-null
--     outcome: there is no last write to date;
--   * its indexes are consumer_push_sends_pkey (id) and
--     consumer_push_sends_notification_key (notification_id): none on either
--     column, and no foreign key from or to either;
--   * pg_depend holds one object on them: the CHECK
--     consumer_push_sends_outcome_check (char_length(outcome) between 1 and
--     40), which only guards the column it goes with;
--   * both are plain nullable columns: no default, not generated, no column
--     grant; the table has no trigger, no policy, no rule, no publication;
--   * the two function bodies that name the table in any schema
--     (consumer_push_event_claim, wallet_bid_guest_pushes_due) and the one
--     cron command (push-bids) name neither column and use no select *,
--     %rowtype or to_jsonb on it; no view names the table;
--   * pg_stat_statements holds no statement on the table naming either column.
-- main: the one writer, _shared/notifications/push.ts, updates sent_at and
-- claimed_at by notification_id; no app, package or script names the table.
-- Deployed and retired (the 55 consumer-web-* functions bundled 2026-12-03,
-- kept for old phone builds): their bundles still carry the old
-- sendReservationPush, which names both columns, but nothing in any of the 55
-- bundles calls it or its one caller notifyReservationOutcome. It cannot run.
--
-- Data: any row with a value in either column is copied to
-- internal.consumer_push_sends_reservation_outcome_7878_backup before the
-- drop. On production that copy moves 0 rows; it is written so a replay on a
-- database that does hold values loses none. The backup table is kept, has
-- RLS on and no client grant, and carries no foreign key so it outlives its
-- rows.
--
-- Lock: drop column is a catalog-only change, no table rewrite; its ACCESS
-- EXCLUSIVE lock on this empty table (0 rows) is instant.
--
-- Rollback: a follow-up migration runs
--   alter table public.consumer_push_sends
--     add column if not exists reservation_id uuid,
--     add column if not exists outcome text;
--   alter table public.consumer_push_sends
--     add constraint consumer_push_sends_outcome_check
--     check (char_length(outcome) between 1 and 40);
--   update public.consumer_push_sends s
--      set reservation_id = b.reservation_id, outcome = b.outcome
--     from internal.consumer_push_sends_reservation_outcome_7878_backup b
--    where b.consumer_push_send_id = s.id;
-- (the update restores nothing on production: the backup is empty there.)

create table if not exists internal.consumer_push_sends_reservation_outcome_7878_backup (
  consumer_push_send_id uuid primary key,
  reservation_id        uuid,
  outcome               text,
  backed_up_at          timestamptz not null default now()
);

alter table internal.consumer_push_sends_reservation_outcome_7878_backup enable row level security;

revoke all on table internal.consumer_push_sends_reservation_outcome_7878_backup from public, anon, authenticated;

comment on table internal.consumer_push_sends_reservation_outcome_7878_backup is
  'MESITA-7878: the consumer_push_sends rows that held a reservation_id or an outcome, copied by primary key before the two columns were dropped. Empty on production (the table held no rows). Kept for a rollback; nothing reads it.';

do $$
begin
  if (
    select count(*) from pg_attribute
     where attrelid = 'public.consumer_push_sends'::regclass
       and attname in ('reservation_id', 'outcome') and not attisdropped
  ) = 2 then
    insert into internal.consumer_push_sends_reservation_outcome_7878_backup
      (consumer_push_send_id, reservation_id, outcome)
    select id, reservation_id, outcome from public.consumer_push_sends
     where reservation_id is not null or outcome is not null
    on conflict (consumer_push_send_id) do nothing;
  end if;
end;
$$;

alter table public.consumer_push_sends
  drop column if exists reservation_id,
  drop column if exists outcome;

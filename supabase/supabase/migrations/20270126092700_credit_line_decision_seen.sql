-- MESITA-5737 (Genesis A1, point 33; M1): the owner sees a notice in the
-- Business Console when a credit line request is approved or rejected, until
-- someone who runs the place has read it.
--
-- One stamp per line, decision_seen_at: null while a decided request is
-- unread, the time someone who runs the place first opened the page that
-- shows it. Stored on the server, so it is the same on every device. Written
-- only by business-credit-line-seen (_shared/business/credit-lines.ts,
-- markDecisionsSeen); read by business-place-get (the side menu's dot and the
-- notice on Credit or Onboard). No notification table: one stamp, one dot,
-- one notice.
--
-- The guard (internal.place_credit_lines_guard) now also holds:
--   * the stamp moves once, null → a time, and only on a decided line
--     (approved or rejected), in an update that leaves the status alone;
--   * a decided line's decision (decided_by, decided_at, decision_note) never
--     changes after it is made. admin_decide_credit_line writes them only on
--     a pending line and End writes the ended_* columns, so no writer moves.
-- So the stamp is the only column a place's own door can move on a decided
-- line; the signed terms and the questionnaire stay frozen as before.
--
-- Additive and safe on live data: a nullable column with no default (no
-- rewrite), a check every existing row passes (all null), and every line
-- already decided before this migration stamped as read at its decision time,
-- so no owner is told today about a decision they already saw on the page.
-- Nothing is dropped, renamed or tightened that a function uses. Safe to run
-- twice.
--
-- Rollback: restore internal.place_credit_lines_guard from
-- 20261217100000_credit_line_questionnaire.sql, then drop the constraint and
-- the column.

-- ━━━ 1. The column ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.place_credit_lines
  add column if not exists decision_seen_at timestamptz;

comment on column public.place_credit_lines.decision_seen_at is
  'MESITA-5737: when someone who runs the place first opened the page that shows this line''s decision (Credit, or Onboard before the place is onboarded); null while an approved or rejected request is unread, and on every pending or withdrawn line. Set once by business-credit-line-seen; the guard refuses any other move.';

alter table public.place_credit_lines
  drop constraint if exists place_credit_lines_decision_seen_decided;
alter table public.place_credit_lines
  add constraint place_credit_lines_decision_seen_decided
  check (decision_seen_at is null or status in ('approved', 'rejected'));

-- ━━━ 2. The guard ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- The function of 20261217100000_credit_line_questionnaire.sql with two more
-- rules, the stamp's and the decision's. The trigger itself is unchanged.

create or replace function internal.place_credit_lines_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if (new.place_id, new.livemode, new.request_id, new.usd_cents, new.currency, new.fx_rate, new.fx_date,
      new.fx_source, new.local_cents, new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.terms_version,
      new.text_sha256, new.signed_by, new.signed_by_email, new.signed_at)
     is distinct from
     (old.place_id, old.livemode, old.request_id, old.usd_cents, old.currency, old.fx_rate, old.fx_date,
      old.fx_source, old.local_cents, old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.terms_version,
      old.text_sha256, old.signed_by, old.signed_by_email, old.signed_at) then
    raise exception 'a credit line''s signed terms never change' using errcode = '23514';
  end if;
  -- MESITA-5598: null → answers is refused too, so a line sent without a
  -- questionnaire never gains one later.
  if new.questionnaire is distinct from old.questionnaire then
    raise exception 'a credit line''s questionnaire answers never change' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and old.status <> 'pending' then
    raise exception 'a credit line leaves pending once (% → %)', old.status, new.status using errcode = '23514';
  end if;
  -- MESITA-5737: a decision, once made, is the record the owner is told.
  if old.status <> 'pending'
     and (new.decided_by, new.decided_at, new.decision_note)
         is distinct from (old.decided_by, old.decided_at, old.decision_note) then
    raise exception 'a credit line''s decision never changes' using errcode = '23514';
  end if;
  -- MESITA-5737: the read stamp moves once, null → a time, on a line already
  -- approved or rejected, in an update that leaves the status alone.
  if new.decision_seen_at is distinct from old.decision_seen_at
     and (old.decision_seen_at is not null
          or new.decision_seen_at is null
          or old.status not in ('approved', 'rejected')
          or new.status is distinct from old.status) then
    raise exception 'a credit line''s decision is read once, after it is made' using errcode = '23514';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended credit line stays ended' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function internal.place_credit_lines_guard() from public, anon, authenticated;

-- ━━━ 3. Decisions made before today are read ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- Their owners saw them on Credit or Onboard already; only decisions made
-- from here on raise the notice. Through the guard above (null → a time on a
-- decided line). Idempotent: a stamped line is not matched again.

update public.place_credit_lines
   set decision_seen_at = coalesce(decided_at, now())
 where status in ('approved', 'rejected')
   and decision_seen_at is null;

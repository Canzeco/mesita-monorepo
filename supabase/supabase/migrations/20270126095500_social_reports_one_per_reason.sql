-- MESITA-6157: one report per guest, person and reason. consumer-person-report
-- answers ok for a repeat (23505), so the table holds one row, not one per tap.
-- Repeats already on file are removed first (the earliest stays); then the
-- unique index. Idempotent: no duplicates remain on a second run.

delete from public.social_reports r
using public.social_reports keep
where keep.consumer_id = r.consumer_id
  and keep.reported_id = r.reported_id
  and keep.reason = r.reason
  and (keep.created_at, keep.id) < (r.created_at, r.id);

create unique index if not exists social_reports_one_per_reason_idx
  on public.social_reports (consumer_id, reported_id, reason);

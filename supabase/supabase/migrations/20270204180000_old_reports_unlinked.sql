-- MESITA-7175: the two report tables MESITA-7148 retired let go of the guest.
--
-- Their rows are in public.reports, and production held none in either on
-- 2026-12-16. Closing an account no longer deletes from them, so they may not
-- point at a guest: every foreign key to one is classified in
-- delete-history-free.ts. The tables themselves stay until the functions that
-- still name them are replaced (contract-drops); MESITA-7154 drops them.

-- A row written since the copy, if any.
insert into public.reports (id, category, sender, consumer_id, place_id, created_at, resolved_at, resolved_by, resolution)
select id, 'place_closed', 'guest', consumer_id, place_id, created_at, answered_at, answered_by, resolution
  from public.place_closed_reports
on conflict do nothing;
insert into public.reports (id, category, sender, consumer_id, reported_id, reason, note, created_at)
select id, 'person_reported', 'guest', consumer_id, reported_id, reason, note, created_at
  from public.social_reports
on conflict do nothing;

alter table public.place_closed_reports drop constraint place_closed_reports_consumer_id_fkey;
alter table public.social_reports drop constraint social_reports_consumer_id_fkey;
alter table public.social_reports drop constraint social_reports_reported_id_fkey;

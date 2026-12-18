-- MESITA-7392 (Pato, 2026-12-18: "just report, and then you say what and
-- notes"): a guest reports anything wrong with a place, not only that it
-- closed. place_problem carries what is wrong in reason; a closed place stays
-- place_closed, so Closures reads what it read before. Only wider checks: every
-- row that passed still passes.

alter table public.reports
  drop constraint reports_category_check,
  drop constraint reports_reason_check,
  drop constraint reports_about_chk,
  add constraint reports_category_check check (category in
    ('place_closed', 'place_problem', 'credits_not_accepted', 'person_reported', 'guest_reported_by_business', 'feedback')),
  add constraint reports_reason_check check (reason in
    ('harassment', 'spam', 'inappropriate', 'wrong_info', 'wrong_photos', 'other')),
  add constraint reports_about_chk check (case category
    when 'place_closed' then sender = 'guest' and place_id is not null
    when 'place_problem' then sender = 'guest' and place_id is not null and reason is not null
      and reason in ('wrong_info', 'wrong_photos', 'other') and (reason <> 'other' or note is not null)
    when 'credits_not_accepted' then sender = 'guest' and place_id is not null
    when 'person_reported' then sender = 'guest' and reported_id is not null and reason is not null
      and reason in ('harassment', 'spam', 'inappropriate', 'other')
    when 'guest_reported_by_business' then sender = 'business' and place_id is not null and reported_id is not null and note is not null
    when 'feedback' then note is not null
  end);

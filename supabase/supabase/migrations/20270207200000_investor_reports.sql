-- MESITA-7547 (Pato, 2026-12-20: "send to Revisions in the admin page, not
-- direct email"): mesita.ai/investors' form. A message is one more report,
-- category `investor`, sent by a visitor with no account like `contact`, so
-- it arrives on Admin > Reports under Investors. Only wider checks: every
-- row that passed still passes.

alter table public.reports
  drop constraint reports_category_check,
  drop constraint reports_contact_chk,
  drop constraint reports_about_chk,
  add constraint reports_category_check check (category in
    ('place_closed', 'place_problem', 'credits_not_accepted', 'person_reported', 'guest_reported_by_business', 'feedback', 'contact', 'investor')),
  add constraint reports_contact_chk check (
    (category in ('contact', 'investor')) = (sender = 'visitor')
    and (category in ('contact', 'investor')) = (contact_email is not null)
    and (category in ('contact', 'investor') or contact_name is null)),
  add constraint reports_about_chk check (case category
    when 'place_closed' then sender = 'guest' and place_id is not null
    when 'place_problem' then sender = 'guest' and place_id is not null and reason is not null
      and reason in ('wrong_info', 'wrong_photos', 'other') and (reason <> 'other' or note is not null)
    when 'credits_not_accepted' then sender = 'guest' and place_id is not null
    when 'person_reported' then sender = 'guest' and reported_id is not null and reason is not null
      and reason in ('harassment', 'spam', 'inappropriate', 'other')
    when 'guest_reported_by_business' then sender = 'business' and place_id is not null and reported_id is not null and note is not null
    when 'feedback' then note is not null
    when 'contact' then note is not null
    when 'investor' then note is not null
  end);

comment on column public.reports.contact_name is
  'MESITA-7445, MESITA-7547: the name a visitor typed on mesita.ai''s Contact or Investors form. Only a contact or investor report has one.';
comment on column public.reports.contact_email is
  'MESITA-7445, MESITA-7547: where to answer a visitor''s message. Every contact and investor report has one; no other report does.';

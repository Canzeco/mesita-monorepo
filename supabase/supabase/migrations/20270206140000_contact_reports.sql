-- MESITA-7445 (Pato, 2026-12-18: "in admin also add some contact view in
-- revisions"): mesita.ai's Contact form. A message is one more report,
-- category `contact`, sent by a visitor with no account, so it arrives on
-- Admin > Reports and is resolved like any other. Only wider checks and two
-- new nullable columns: every row that passed still passes.

alter table public.reports
  add column contact_name text check (char_length(contact_name) between 1 and 120),
  add column contact_email text check (char_length(contact_email) between 3 and 254);

comment on column public.reports.contact_name is
  'MESITA-7445: the name a visitor typed on mesita.ai''s Contact form. Only a contact report has one.';
comment on column public.reports.contact_email is
  'MESITA-7445: where to answer a visitor''s Contact message. Every contact report has one; no other report does.';

alter table public.reports
  drop constraint reports_category_check,
  drop constraint reports_sender_check,
  drop constraint reports_about_chk,
  add constraint reports_category_check check (category in
    ('place_closed', 'place_problem', 'credits_not_accepted', 'person_reported', 'guest_reported_by_business', 'feedback', 'contact')),
  -- A visitor has no account: consumer_id and member_id stay null (reports_sender_chk).
  add constraint reports_sender_check check (sender in ('guest', 'business', 'visitor')),
  add constraint reports_contact_chk check (
    (category = 'contact') = (sender = 'visitor')
    and (category = 'contact') = (contact_email is not null)
    and (category = 'contact' or contact_name is null)),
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
  end);

-- Admin > Reports reads the visitor too. The body is 20270202210000's own,
-- plus `contact`.
create or replace function public.admin_reports(p_category text default null, p_status text default 'open',
                                                p_before jsonb default null, p_limit integer default 50)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with found as (
    select r.*, row_number() over (order by r.created_at desc, r.id desc) as n
      from public.reports r
     where (p_category is null or r.category = p_category)
       and (r.resolved_at is null) = (p_status = 'open')
       and (p_before is null
            or (r.created_at, r.id) < ((p_before ->> 'created_at')::timestamptz, (p_before ->> 'id')::uuid))
     order by r.created_at desc, r.id desc
     limit p_limit + 1
  ),
  people as (
    select c.id, jsonb_build_object(
             'id', c.id,
             'name', coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')),
             'code', c.code, 'phone', c.phone, 'deleted', c.deleted_at is not null) as person
      from public.consumers c
     where c.id in (select consumer_id from found union select reported_id from found)
  )
  select jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(o.category, o.n), '{}'::jsonb)
                 from (select category, count(*)::integer as n from public.reports where resolved_at is null group by 1) o),
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'category', f.category, 'status', case when f.resolved_at is null then 'open' else 'resolved' end,
        'created_at', f.created_at, 'reason', f.reason, 'note', f.note,
        'sender', f.sender, 'guest', g.person, 'member_email', mu.email,
        'contact', case when f.contact_email is null then null
                        else jsonb_build_object('name', f.contact_name, 'email', f.contact_email) end,
        'place', case when p.id is null then null else jsonb_build_object('id', p.id, 'name', p.name) end,
        'reported', rp.person, 'ticket_type', f.ticket_type, 'ticket_id', f.ticket_id,
        'resolved_at', f.resolved_at, 'resolved_by_email', ru.email,
        'resolution', f.resolution, 'resolution_note', f.resolution_note)
        order by f.n)
      from found f
      left join people g on g.id = f.consumer_id
      left join people rp on rp.id = f.reported_id
      left join public.places p on p.id = f.place_id
      left join auth.users mu on mu.id = f.member_id
      left join auth.users ru on ru.id = f.resolved_by
     where f.n <= p_limit), '[]'::jsonb),
    'next', (select jsonb_build_object('created_at', f.created_at, 'id', f.id)
               from found f where f.n = p_limit and exists (select 1 from found x where x.n = p_limit + 1)));
$function$;

revoke all on function public.admin_reports(text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.admin_reports(text, text, jsonb, integer) to service_role;

-- The form is open to anyone, so its rows are bounded per caller (a keyed
-- hash of the address): 5 an hour is more than a person writes, and far less
-- than a script wants. On conflict do nothing: a re-run never puts back a
-- number Pato changed in Admin > Limits.
insert into public.app_limits (key, max, window_seconds) values
  ('contact_messages_per_caller_hour', 5, 3600)
on conflict (key) do nothing;

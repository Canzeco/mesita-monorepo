-- MESITA-7449 (Pato, 2026-12-18: "there is no open or resolved"): Admin ›
-- Reports is one list, so admin_reports answers every report when no status is
-- asked for. The body is main's own (20270206140000); only the status test and
-- its default changed, and an agent's own deploy check, sent from
-- deploy-test@mesita.ai, never shows (Pato: no devops in Reports). resolved_at stays: Closures still answers a place's
-- closed reports with it.

create or replace function public.admin_reports(p_category text default null, p_status text default null,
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
       and r.contact_email is distinct from 'deploy-test@mesita.ai'
       and (p_status is null or (r.resolved_at is null) = (p_status = 'open'))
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

comment on function public.admin_reports(text, text, jsonb, integer) is
  'Admin > Reports: one page of reports, newest first, by category and status (open, resolved, or both when null), and how many are open in each category, counted on every read. service_role only.';

-- MESITA-7262 — Business › Activity: Likes is its own page (Pato, 2026-12-17:
-- "maybe lets divide views and likes").
--
-- place_views_log takes p_kinds, so each page reads only its own events and
-- pages through them without gaps. Null, the default, is every kind: the Edge
-- Function deployed before this and older phone builds read as they did. The
-- rest of the body is unchanged from 20270126095600.
--
-- Rollback: drop this function and recreate it from 20270126095600.

-- contract-drop-ok: unused the name stays: recreated below with one more argument (defaulted); the caller's named arguments still resolve
drop function public.place_views_log(uuid, timestamptz, integer, text, text, bigint);

create function public.place_views_log(
  p_place_id uuid,
  p_before timestamptz default null,
  p_limit integer default 31,
  p_customer text default null,
  p_before_kind text default null,
  p_before_id bigint default null,
  p_kinds text[] default null
)
returns table(consumer_id uuid, kind text, created_at timestamptz, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text, anonymous_id uuid, event_id bigint)
language sql
stable security definer
set search_path to 'public'
as $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when c.id is not null then public.place_shown_handle(c) end,
         case when v.named then i.instagram_followers_count end,
         c.plan,
         not v.named,
         c.id is not null
           and i.instagram_handle is not null
           and i.instagram_verified_at is not null,
         public.place_customer_key(p_place_id, e.consumer_id),
         e.anonymous_id,
         e.id
    from public.place_events e
    left join public.consumers c on c.id = e.consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
    cross join lateral (
      select c.id is not null and public.place_activity_visible(c) as named
    ) v
   where e.place_id = p_place_id
     and (e.consumer_id is null or c.deleted_at is null)
     and (e.consumer_id is null or c.id is not null)
     -- order is created_at desc, kind, id: the cursor is the last row of the page
     and (p_before is null
          or e.created_at < p_before
          or (p_before_kind is not null and e.created_at = p_before
              and (e.kind > p_before_kind
                   or (e.kind = p_before_kind and p_before_id is not null and e.id > p_before_id))))
     and (p_kinds is null or e.kind = any(p_kinds))
     and (p_customer is null or public.place_customer_key(p_place_id, e.consumer_id) = p_customer)
   order by e.created_at desc, e.kind, e.id
   limit least(greatest(p_limit, 1), 200)
$function$;

comment on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]) is
  'MESITA-3213: Business Views'' log, newest first. Who is named follows place_activity_feed; the handle by place_shown_handle (MESITA-4659: opt-in). MESITA-4538: an optional customer filter. MESITA-4678: a signed-out open is a row with no person and no customer key. MESITA-6168: anonymous_id and event_id per row; the page after is the compound cursor (p_before, p_before_kind, p_before_id) of the last row. MESITA-7262: p_kinds keeps only those kinds (Views reads viewed and shared, Likes reads saved); null is every kind. Reads place_events as place_views_events does (no closed account). service_role only.';

revoke all on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]) from public;
revoke execute on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]) from anon, authenticated;
grant execute on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]) to service_role;

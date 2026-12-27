-- MESITA-8041 — A place writes a short notification and sends it to the
-- guests who hold its Loyalty Card (Pato, 2026-12-26). One row a send in
-- place_notices, one Me › Notifications row a holder. The doors are
-- business-notices-send and business-notices-list, behind the flag
-- place_notices, which is off.

create table public.place_notices (
  id uuid primary key,
  place_id uuid not null references public.places (id) on delete cascade,
  sent_by uuid,
  body text not null,
  recipients integer not null check (recipients >= 1),
  created_at timestamptz not null default now(),
  constraint place_notices_body_shape check (char_length(body) between 1 and 160 and body = btrim(body))
);
comment on table public.place_notices is
  'MESITA-8041: one row each time a place sent a notification to the guests who hold its Loyalty Card: the words, how many guests it went to, and when. Written only by place_notice_send. sent_by is the person on the place''s team who pressed Send, kept as a plain id.';

create index place_notices_place_idx on public.place_notices (place_id, created_at desc);

alter table public.place_notices enable row level security;
revoke all on table public.place_notices from public, anon, authenticated;
grant select on table public.place_notices to service_role;

-- The list as it stands plus one, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
begin
  if coalesce(v_def, '') like '%''place_notice''::text%' then
    return;
  end if;
  if coalesce(v_def, '') not like '%''place_reported''::text%' then
    raise exception 'MESITA-8041: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check '
    || replace(v_def, '''place_reported''::text', '''place_reported''::text, ''place_notice''::text');
end
$kinds$;

create function public.place_notice_send(p_id uuid, p_place_id uuid, p_by uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_body text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
  v_old public.place_notices;
  v_name text;
  v_count integer;
begin
  if p_id is null or p_place_id is null then
    return jsonb_build_object('outcome', 'bad_request');
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 160 then
    return jsonb_build_object('outcome', 'bad_text');
  end if;
  -- One send at a time for a place, so a repeat of the same send waits and
  -- then finds its row.
  perform pg_advisory_xact_lock(hashtextextended('place_notice_send:' || p_place_id::text, 0));
  select * into v_old from public.place_notices where id = p_id;
  if found then
    if v_old.place_id <> p_place_id then
      return jsonb_build_object('outcome', 'bad_request');
    end if;
    return jsonb_build_object('outcome', 'sent', 'again', true, 'id', v_old.id,
      'recipients', v_old.recipients, 'created_at', v_old.created_at);
  end if;
  if not public.reward_place_open(p_place_id) then
    return jsonb_build_object('outcome', 'off');
  end if;
  select count(*)::integer into v_count from public.reward_memberships
    where place_id = p_place_id and left_at is null;
  if v_count = 0 then
    return jsonb_build_object('outcome', 'no_holders');
  end if;
  select name into v_name from public.places where id = p_place_id;

  insert into public.place_notices (id, place_id, sent_by, body, recipients)
  values (p_id, p_place_id, p_by, v_body, v_count)
  returning * into v_old;
  insert into public.consumer_notifications (id, consumer_id, kind, payload)
  select gen_random_uuid(), m.consumer_id, 'place_notice',
         jsonb_strip_nulls(jsonb_build_object('key', p_id, 'place_id', p_place_id,
           'place_name', nullif(btrim(coalesce(v_name, '')), ''), 'body', v_body))
    from public.reward_memberships m
    where m.place_id = p_place_id and m.left_at is null;

  return jsonb_build_object('outcome', 'sent', 'id', v_old.id, 'recipients', v_count, 'created_at', v_old.created_at);
end;
$$;
comment on function public.place_notice_send(uuid, uuid, uuid, text) is
  'MESITA-8041: a place''s notification to the guests who hold its Loyalty Card. Writes one place_notices row and one consumer_notifications row (kind place_notice) for each holder who has not left, in one transaction. The same id again writes nothing and answers the first send. Outcomes: sent, off (the place''s card is not running), no_holders, bad_text (empty or over 160 characters), bad_request. The flag, the limit and the check on the words are the Edge Function''s.';

revoke all on function public.place_notice_send(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.place_notice_send(uuid, uuid, uuid, text) to service_role;

-- One a week a place: a guest who took a card did not ask for a feed.
insert into public.app_limits (key, max, window_seconds) values
  ('place_notices_per_place_week', 1, 604800)
on conflict (key) do nothing;

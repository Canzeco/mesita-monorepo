-- MESITA-5896 (Genesis, follow-up of MESITA-5708 / 5760) — a limit counts
-- each act once, and the guest's poll reads its hits by an index.
--
--   app_limit_takes.ref   the act a take belongs to (a voucher buy's
--                         request_id, an add's own id): an id, never a value
--                         in clear. Null for a door whose every call is a new
--                         act.
--   limit_take(key, subject, ref)
--                         as limit_take(key, subject), and a second take with
--                         the same ref inside the window records nothing and
--                         answers {ok: true, code: 'again'}: two taps of one
--                         purchase at the same moment spend one slot. The
--                         per-(key, subject) advisory lock already orders the
--                         two, so the second one sees the first's row.
--   limit_take(key, subject)
--                         unchanged for its callers (pay_bill_open, every
--                         Edge Function door without a ref): it is now the
--                         three-argument take with a null ref.
--   app_limit_hits (key, subject, at desc)
--                         the read every guest QR poll runs (limitHitSince by
--                         key and subject since a time).
--
-- Additive and idempotent: one nullable column, two indexes, one new
-- function, one function body replaced with the same answers.

alter table public.app_limit_takes add column if not exists ref text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'app_limit_takes_ref_shape' and conrelid = 'public.app_limit_takes'::regclass
  ) then
    alter table public.app_limit_takes
      add constraint app_limit_takes_ref_shape check (ref is null or ref ~ '^[0-9a-f-]{32,64}$');
  end if;
end
$$;

-- One take per act: the lock decides who writes it, the index refuses a
-- second row whatever the path.
create unique index if not exists app_limit_takes_ref_idx
  on public.app_limit_takes (key, subject, ref) where ref is not null;

create index if not exists app_limit_hits_subject_idx
  on public.app_limit_hits (key, subject, at desc);

comment on column public.app_limit_takes.ref is
  'MESITA-5896 The act this take belongs to (a voucher buy''s request_id): an id or a hash in lowercase hex. A second limit_take with the same ref inside the window takes nothing. Null: every take is a new act.';

-- ━━━ The take, with the act it belongs to ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Answers as limit_take(key, subject) (MESITA-5708), plus:
--   {ok: true, code: 'again', used, max}   this ref already holds a take
--                                          inside the window: nothing written
create or replace function public.limit_take(p_key text, p_subject text, p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_max integer;
  v_window interval;
  v_enabled boolean;
  v_now timestamptz;
  v_used integer;
  v_retry_at timestamptz;
begin
  if p_key is null or btrim(p_key) = '' then
    raise exception 'limit_take: key is required' using errcode = '22023';
  end if;
  if p_subject is null or p_subject !~ '^[0-9a-f-]{32,64}$' then
    raise exception 'limit_take: the subject must be an id or a hash in lowercase hex (32 to 64 characters), never a value in clear'
      using errcode = '22023';
  end if;
  if p_ref is not null and p_ref !~ '^[0-9a-f-]{32,64}$' then
    raise exception 'limit_take: the ref must be an id or a hash in lowercase hex (32 to 64 characters)'
      using errcode = '22023';
  end if;

  select l.max, make_interval(secs => l.window_seconds), l.enabled
    into v_max, v_window, v_enabled
    from public.app_limits l
   where l.key = p_key;
  if not found then
    return jsonb_build_object('ok', true, 'code', 'no_limit');
  end if;
  if not v_enabled then
    return jsonb_build_object('ok', true, 'code', 'off');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('limit_take:' || p_key || ':' || p_subject, 0));
  -- Read the clock after the lock: a take that waited counts from now.
  v_now := clock_timestamp();

  delete from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject and t.at <= v_now - v_window;

  delete from public.app_limit_takes t
   where t.id in (select s.id from public.app_limit_takes s
                   where s.at < v_now - interval '90 days'
                   order by s.at limit 500 for update skip locked);
  delete from public.app_limit_hits h
   where h.id in (select s.id from public.app_limit_hits s
                   where s.at < v_now - interval '90 days'
                   order by s.at limit 500 for update skip locked);

  select count(*) into v_used
    from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject;

  -- The same act again (a second tap of one purchase): its slot is taken.
  if p_ref is not null and exists (
    select 1 from public.app_limit_takes t
     where t.key = p_key and t.subject = p_subject and t.ref = p_ref
  ) then
    return jsonb_build_object('ok', true, 'code', 'again', 'used', v_used, 'max', v_max);
  end if;

  if v_used < v_max then
    insert into public.app_limit_takes (key, subject, at, ref) values (p_key, p_subject, v_now, p_ref);
    return jsonb_build_object('ok', true, 'code', 'ok', 'used', v_used + 1, 'max', v_max);
  end if;

  insert into public.app_limit_hits (key, subject, at) values (p_key, p_subject, v_now);
  -- A slot frees when enough of the oldest takes leave the window to bring
  -- the count under max (more than one when the number was lowered).
  select t.at + v_window into v_retry_at
    from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject
   order by t.at, t.id
   offset (v_used - v_max) limit 1;
  return jsonb_build_object('ok', false, 'code', 'limit', 'max', v_max, 'retry_at', v_retry_at);
end;
$function$;

revoke all on function public.limit_take(text, text, text) from public;
revoke execute on function public.limit_take(text, text, text) from anon, authenticated;
grant execute on function public.limit_take(text, text, text) to service_role;

comment on function public.limit_take(text, text, text) is
  'MESITA-5896 limit_take with the act it belongs to: a second take with the same ref inside the window writes nothing and answers code again. Otherwise as limit_take(key, subject). service_role only.';

-- The two-argument take is the same take with no act: every take is new.
create or replace function public.limit_take(p_key text, p_subject text)
returns jsonb
language sql
security definer
set search_path = public
as $function$
  select public.limit_take(p_key, p_subject, null::text);
$function$;

revoke all on function public.limit_take(text, text) from public;
revoke execute on function public.limit_take(text, text) from anon, authenticated;
grant execute on function public.limit_take(text, text) to service_role;

comment on function public.limit_take(text, text) is
  'MESITA-5708 The one take for every named limit in app_limits: allows and records a take, or refuses, records a hit in app_limit_hits and answers when a slot frees. A disabled limit and an unknown key allow and write nothing. MESITA-5896: limit_take(key, subject, null). service_role only.';

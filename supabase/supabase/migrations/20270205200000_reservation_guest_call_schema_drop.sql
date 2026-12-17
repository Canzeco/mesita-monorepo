-- MESITA-7296: drop the guest-call schema. Mesita calls no guest (Pato
-- 2026-12-17: "remove it. its zombie now"); MESITA-7295 took every read and
-- write of it out of the Edge Functions. This drops what is left:
--   * the callback and reminder rows of reservation_calls (live 2026-12-17:
--     callback none/skipped, reminder idle/skipped; none scheduled or in flight)
--     and those kinds from its kind and status checks;
--   * guest_cancel from the notice subkinds (no row uses it);
--   * reservations.consumer_notify and confirm_notify with their checks;
--   * the two notify parameters of reservation_insert_capped.
-- reservation_calls_create and reservation_write stop naming them.
--
-- Rollback: re-add the columns (text not null, defaults 'call' and 'app', the
-- two checks), re-run 20270205193000_reservation_notify_optional.sql,
-- reservation_write from 20270204234500_reservation_end_reason.sql and the
-- four-row reservation_calls_create; the deleted rows held no live call.

-- 1. Calls: two kinds left.
create or replace function internal.reservation_calls_create()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  insert into reservation_calls (reservation_id, kind, status, planned)
  values (new.id, 'attempt', 'idle', 2), (new.id, 'notice', 'none', 0)
  on conflict (reservation_id, kind) do nothing;
  return null;
end;
$function$;

delete from public.reservation_calls where kind in ('callback', 'reminder');

alter table public.reservation_calls drop constraint reservation_calls_kind_check;
alter table public.reservation_calls add constraint reservation_calls_kind_check
  check (kind in ('attempt', 'notice'));

alter table public.reservation_calls drop constraint reservation_calls_status_check;
alter table public.reservation_calls add constraint reservation_calls_status_check
  check (
    (kind = 'attempt' and status in ('idle', 'running', 'scheduled', 'answered', 'error', 'exhausted', 'cancelled'))
    or (kind = 'notice' and status in ('none', 'pending', 'scheduled', 'running', 'done', 'failed', 'skipped'))
  );

alter table public.reservation_calls drop constraint reservation_calls_subkind_check;
alter table public.reservation_calls add constraint reservation_calls_subkind_check
  check (subkind is null or subkind in ('place_cancel', 'change_declined', 'offer_taken'));

-- 2. reservation_write, without the notify columns.
create or replace function public.reservation_write(
  p_id uuid,
  p_row jsonb,
  p_calls jsonb,
  p_change jsonb,
  p_guards jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_t reservations;
  v_c reservation_calls;
  v_ch reservation_changes;
  v_g jsonb;
  v_doc jsonb;
  v_col text;
  v_kind text;
  v_part jsonb;
  v_row jsonb := coalesce(p_row, '{}'::jsonb);
begin
  select * into v_t from reservations where id = p_id for update;
  if not found then
    return false;
  end if;

  for v_g in select value from jsonb_array_elements(coalesce(p_guards, '[]'::jsonb)) loop
    v_col := v_g ->> 'c';
    if v_g ->> 't' = 'row' then
      v_doc := to_jsonb(v_t);
    elsif v_g ->> 't' = 'change' then
      v_doc := coalesce(
        (select to_jsonb(l) from reservation_changes l where l.reservation_id = p_id
          order by l.proposed_at desc, l.id desc limit 1),
        '{"status": "none"}'::jsonb);
    else
      v_doc := (select to_jsonb(c) from reservation_calls c where c.reservation_id = p_id and c.kind = v_g ->> 't');
    end if;
    if v_doc is null or not reservation_guard_holds(v_doc, v_g ->> 'op', v_col, v_g -> 'v') then
      return false;
    end if;
  end loop;

  -- Always runs, so every write stamps the reservation's updated_at.
  v_t := jsonb_populate_record(v_t, v_row);
  update reservations r set
      consumer_id = v_t.consumer_id,
      place_id = v_t.place_id,
      reserved_at = v_t.reserved_at,
      party_size = v_t.party_size,
      status = v_t.status,
      notes = v_t.notes,
      confirmed_at = v_t.confirmed_at,
      cancelled_at = v_t.cancelled_at,
      reference_code = v_t.reference_code,
      is_test = v_t.is_test,
      place_phone = v_t.place_phone,
      consumer_phone = v_t.consumer_phone,
      reported_verdict = v_t.reported_verdict,
      alternatives = v_t.alternatives,
      outcome_note = v_t.outcome_note,
      end_reason = v_t.end_reason,
      consumer_confirmed_at = v_t.consumer_confirmed_at,
      cancelled_by = v_t.cancelled_by,
      negotiation_rounds = v_t.negotiation_rounds,
      run_id = v_t.run_id,
      claimed_at = v_t.claimed_at,
      outage_retries = v_t.outage_retries,
      reschedules_today = v_t.reschedules_today,
      reschedules_day = v_t.reschedules_day,
      modification_of = v_t.modification_of,
      guest_first_name = v_t.guest_first_name,
      guest_last_name = v_t.guest_last_name,
      request_id = v_t.request_id,
      time_window_minutes = v_t.time_window_minutes,
      seating = v_t.seating,
      reported_time = v_t.reported_time,
      confirmed_terms = v_t.confirmed_terms
  where r.id = p_id;

  for v_kind, v_part in select key, value from jsonb_each(coalesce(p_calls, '{}'::jsonb)) loop
    insert into reservation_calls (reservation_id, kind, status, planned)
    values (p_id, v_kind,
            case when v_kind = 'attempt' then 'idle' else 'none' end,
            case when v_kind = 'attempt' then 2 else 0 end)
    on conflict (reservation_id, kind) do nothing;
    select * into v_c from reservation_calls where reservation_id = p_id and kind = v_kind;
    v_c := jsonb_populate_record(v_c, v_part);
    update reservation_calls c set
      subkind = v_c.subkind,
      status = v_c.status,
      attempts = v_c.attempts,
      planned = v_c.planned,
      next_at = v_c.next_at,
      last_at = v_c.last_at,
      conversation_id = v_c.conversation_id,
      log = v_c.log,
      note = v_c.note,
      updated_at = now()
    where c.reservation_id = p_id and c.kind = v_kind;
  end loop;

  if p_change is not null and p_change <> '{}'::jsonb then
    if p_change ->> 'status' = 'proposed' and p_change ? 'proposed_at' then
      update reservation_changes set status = 'replaced', answered_at = coalesce(answered_at, now())
       where reservation_id = p_id and status = 'proposed';
      v_ch := jsonb_populate_record(null::reservation_changes, p_change);
      insert into reservation_changes (reservation_id, status, reserved_at, party_size, note, proposed_at, expires_at, answered_at)
      values (p_id, v_ch.status, v_ch.reserved_at, v_ch.party_size, v_ch.note,
              coalesce(v_ch.proposed_at, now()), v_ch.expires_at, v_ch.answered_at);
    else
      select * into v_ch from reservation_changes l where l.reservation_id = p_id
       order by l.proposed_at desc, l.id desc limit 1;
      if not found then
        raise exception 'reservation % has no change to update', p_id using errcode = 'P0002';
      end if;
      v_ch := jsonb_populate_record(v_ch, p_change);
      update reservation_changes ch set
        status = v_ch.status,
        reserved_at = v_ch.reserved_at,
        party_size = v_ch.party_size,
        note = v_ch.note,
        proposed_at = v_ch.proposed_at,
        expires_at = v_ch.expires_at,
        answered_at = v_ch.answered_at
      where ch.id = v_ch.id;
    end if;
  end if;

  return true;
end;
$$;


-- 3. reservation_insert_capped, without the notify parameters.
drop function public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text
);

create function public.reservation_insert_capped(
  p_consumer_id uuid,
  p_place_id uuid,
  p_reference_code text,
  p_reserved_at timestamp with time zone,
  p_party_size integer,
  p_notes text,
  p_guest_first_name text default null,
  p_guest_last_name text default null,
  p_request_id uuid default null,
  p_time_window_minutes integer default null,
  p_seating text default null,
  p_month_start timestamp with time zone default null,
  p_cap integer default null,
  p_live_since timestamp with time zone default null,
  p_is_test boolean default false,
  p_consumer_phone text default null
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  existing uuid;
  live_id uuid;
  n integer;
  new_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_consumer_id::text, 4139));

  if p_request_id is not null then
    select id into existing
    from public.reservations
    where consumer_id = p_consumer_id and request_id = p_request_id;
    if existing is not null then
      return jsonb_build_object('ok', true, 'replay', true, 'id', existing);
    end if;
  end if;

  select id into live_id
  from public.reservations
  where consumer_id = p_consumer_id
    and place_id = p_place_id
    and status in ('pending', 'confirmed')
    and reserved_at >= p_live_since
  limit 1;
  if live_id is not null then
    return jsonb_build_object('ok', false, 'code', 'already_reserved', 'reservation_id', live_id);
  end if;

  if p_cap is not null then
    n := public.reservation_month_used(p_consumer_id, p_month_start);
    if n >= p_cap then
      insert into public.app_limit_hits (key, subject)
      values ('reservations_per_guest_month', p_consumer_id::text);
      return jsonb_build_object('ok', false, 'code', 'reservation_limit_reached', 'limit', p_cap);
    end if;
  end if;

  begin
    insert into public.reservations (
      consumer_id, place_id, reference_code, reserved_at, party_size, notes,
      status, guest_first_name, guest_last_name,
      request_id, time_window_minutes, seating, is_test, consumer_phone
    ) values (
      p_consumer_id, p_place_id, p_reference_code, p_reserved_at, p_party_size, p_notes,
      'pending', p_guest_first_name, p_guest_last_name,
      p_request_id, p_time_window_minutes, p_seating, coalesce(p_is_test, false), p_consumer_phone
    )
    returning id into new_id;
  exception when unique_violation then
    if p_request_id is not null then
      select id into existing
      from public.reservations
      where consumer_id = p_consumer_id and request_id = p_request_id;
      if existing is not null then
        return jsonb_build_object('ok', true, 'replay', true, 'id', existing);
      end if;
    end if;
    return jsonb_build_object('ok', false, 'code', 'reference_taken');
  end;

  update public.reservation_calls
     set status = 'scheduled', next_at = now(), updated_at = now()
   where reservation_id = new_id and kind = 'attempt';

  return jsonb_build_object('ok', true, 'replay', false, 'id', new_id);
end;
$function$;

revoke all on function public.reservation_insert_capped(uuid, uuid, text, timestamptz, integer, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text) from public, anon, authenticated;
grant execute on function public.reservation_insert_capped(uuid, uuid, text, timestamptz, integer, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text) to service_role;

comment on function public.reservation_insert_capped(uuid, uuid, text, timestamptz, integer, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text) is
  'MESITA-4139: one guest lock, then the monthly cap, the live ticket at this place, and the insert. The cap counts every ticket the guest made since p_month_start, whatever it became (MESITA-7158); only is_test ones stay out. p_cap null lifts the cap; over it, one app_limit_hits row. p_is_test (MESITA-5921) stamps reservations.is_test: test mode was on when the booking was made. p_consumer_phone (MESITA-6192) is a number typed on an older build (null = the account''s). Mesita calls no guest, so the guest has no notify choice (MESITA-7296). Service role only.';

-- 4. The notify columns.
alter table public.reservations drop constraint reservations_consumer_notify_check;
alter table public.reservations drop constraint reservations_confirm_notify_check;
-- #7071 removed the last column read; reservation-list.ts only answers a constant
-- consumer_notify: "app" for shipped app builds.
-- contract-drop-ok: #7071
alter table public.reservations drop column consumer_notify;
alter table public.reservations drop column confirm_notify;

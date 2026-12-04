-- MESITA-5451 5b: contract. reservation_tickets loses the 29 columns that
-- moved to reservation_calls / reservation_changes in 5a, becomes
-- `reservations`, and its `state` becomes `status`. A pass-through view under
-- the old name (old names: `state`) keeps the functions deployed before this
-- PR working until they redeploy; the next PR drops it. The SQL functions
-- move to the new names; reservation_write also takes the old `state` key
-- for the same window.
--
-- admin_reset_database wipes every table not in admin_reset_preserve and
-- names no reservation table, and admin_reset_preserve lists none: neither
-- changes. The new tables are wiped like the old one.

drop trigger reservation_calls_mirror on public.reservation_tickets;
drop function public.reservation_calls_mirror();

-- The call engine reads and writes reservation_calls / reservation_changes since MESITA-5500.
-- contract-drop-ok: #5408
alter table public.reservation_tickets
  drop column call_attempts,
  drop column last_conversation_id,
  drop column last_called_at,
  drop column last_call_state,
  drop column attempts,
  drop column attempts_planned,
  drop column attempts_state,
  drop column callback_state,
  drop column callback_conversation_id,
  drop column callback_at,
  drop column next_attempt_at,
  drop column callback_attempts,
  drop column callback_next_attempt_at,
  drop column notice_kind,
  drop column notice_state,
  drop column notice_attempts,
  drop column notice_next_at,
  drop column notice_conversation_id,
  drop column reminder_state,
  drop column reminder_at,
  drop column reminder_attempts,
  drop column reminder_conversation_id,
  drop column change_state,
  drop column change_reserved_at,
  drop column change_party_size,
  drop column change_note,
  drop column change_proposed_at,
  drop column change_expires_at,
  drop column change_answered_at;

-- contract-drop-ok: unused the name stays: reservation_tickets is recreated below as a pass-through view with every column
alter table public.reservation_tickets rename to reservations;
-- contract-drop-ok: unused the name stays: the reservation_tickets view below projects status as state
alter table public.reservations rename column state to status;

alter index public.reservation_tickets_pkey rename to reservations_pkey;
alter index public.reservation_tickets_consumer_idx rename to reservations_consumer_idx;
alter index public.reservation_tickets_place_idx rename to reservations_place_idx;
alter index public.reservation_tickets_reference_code_key rename to reservations_reference_code_key;
alter index public.reservation_tickets_consumer_request_key rename to reservations_consumer_request_key;
alter table public.reservations rename constraint reservation_tickets_confirm_notify_check to reservations_confirm_notify_check;
alter table public.reservations rename constraint reservation_tickets_confirmed_terms_len to reservations_confirmed_terms_len;
alter table public.reservations rename constraint reservation_tickets_consumer_id_fkey to reservations_consumer_id_fkey;
alter table public.reservations rename constraint reservation_tickets_consumer_notify_check to reservations_consumer_notify_check;
alter table public.reservations rename constraint reservation_tickets_guest_name_len to reservations_guest_name_len;
alter table public.reservations rename constraint reservation_tickets_party_size_check to reservations_party_size_check;
alter table public.reservations rename constraint reservation_tickets_place_id_fkey to reservations_place_id_fkey;
alter table public.reservations rename constraint reservation_tickets_seating_check to reservations_seating_check;
alter table public.reservations rename constraint reservation_tickets_time_window_check to reservations_time_window_check;
alter trigger reservation_tickets_set_updated_at on public.reservations rename to reservations_set_updated_at;
comment on table public.reservations is
  'A guest''s reservation (was reservation_tickets, MESITA-5451). Its four calls are reservation_calls, a place''s proposed change reservation_changes. Written only by reservation_write and reservation_insert_capped.';

-- Every reservation has its four calls from birth.
create function public.reservation_calls_create()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  insert into reservation_calls (reservation_id, kind, status, planned)
  values (new.id, 'attempt', 'idle', 2), (new.id, 'callback', 'none', 0),
         (new.id, 'notice', 'none', 0), (new.id, 'reminder', 'idle', 0)
  on conflict (reservation_id, kind) do nothing;
  return null;
end;
$$;
create trigger reservations_calls_create after insert on public.reservations
  for each row execute function public.reservation_calls_create();

-- The deploy window's pass-through (old name, old `state`). Dropped next PR.
create view public.reservation_tickets with (security_invoker = true) as
  select id, created_at, updated_at, consumer_id, place_id, reserved_at, party_size,
         status as state, notes, confirmed_at, cancelled_at, reference_code, is_test,
         place_phone, consumer_phone, reported_verdict, alternatives, outcome_note,
         consumer_confirmed_at, cancelled_by, negotiation_rounds, run_id, claimed_at,
         outage_retries, reschedules_today, reschedules_day, modification_of,
         consumer_notify, confirm_notify, guest_first_name, guest_last_name, request_id,
         time_window_minutes, seating, reported_time, confirmed_terms
    from public.reservations;
revoke all on public.reservation_tickets from anon, authenticated;
grant select, insert, update on public.reservation_tickets to service_role;

-- ── reservation_write on the new names ───────────────────────────────────
-- Same contract as 5a. For the deploy window it also takes the old `state`
-- (in p_row and in a row guard); the next PR drops that.
create or replace function public.reservation_write(
  p_id uuid,
  p_row jsonb,
  p_calls jsonb,
  p_change jsonb,
  p_guards jsonb
)
returns boolean
language plpgsql
set search_path = public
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
  if v_row ? 'state' then
    v_row := (v_row - 'state') || jsonb_build_object('status', v_row -> 'state');
  end if;

  select * into v_t from reservations where id = p_id for update;
  if not found then
    return false;
  end if;

  for v_g in select value from jsonb_array_elements(coalesce(p_guards, '[]'::jsonb)) loop
    v_col := v_g ->> 'c';
    if v_g ->> 't' = 'row' then
      v_doc := to_jsonb(v_t);
      if v_col = 'state' then
        v_col := 'status';
      end if;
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
      consumer_confirmed_at = v_t.consumer_confirmed_at,
      cancelled_by = v_t.cancelled_by,
      negotiation_rounds = v_t.negotiation_rounds,
      run_id = v_t.run_id,
      claimed_at = v_t.claimed_at,
      outage_retries = v_t.outage_retries,
      reschedules_today = v_t.reschedules_today,
      reschedules_day = v_t.reschedules_day,
      modification_of = v_t.modification_of,
      consumer_notify = v_t.consumer_notify,
      confirm_notify = v_t.confirm_notify,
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
            case when v_kind in ('attempt', 'reminder') then 'idle' else 'none' end,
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

-- ── reservation_insert_capped on the new names ───────────────────────────
-- The booking call is born scheduled and due now, on its reservation_calls row.
create or replace function public.reservation_insert_capped(p_consumer_id uuid, p_place_id uuid, p_reference_code text, p_reserved_at timestamp with time zone, p_party_size integer, p_notes text, p_consumer_notify text, p_confirm_notify text, p_guest_first_name text, p_guest_last_name text, p_request_id uuid, p_time_window_minutes integer, p_seating text, p_month_start timestamp with time zone, p_cap integer, p_live_since timestamp with time zone)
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
    select count(*) into n
    from public.reservations
    where consumer_id = p_consumer_id
      and is_test = false
      and created_at >= p_month_start
      and status not in ('cancelled', 'declined', 'unreachable', 'unresolved');
    if n >= p_cap then
      return jsonb_build_object('ok', false, 'code', 'reservation_limit_reached', 'limit', p_cap);
    end if;
  end if;

  begin
    insert into public.reservations (
      consumer_id, place_id, reference_code, reserved_at, party_size, notes,
      consumer_notify, confirm_notify, status, guest_first_name, guest_last_name,
      request_id, time_window_minutes, seating
    ) values (
      p_consumer_id, p_place_id, p_reference_code, p_reserved_at, p_party_size, p_notes,
      p_consumer_notify, p_confirm_notify, 'pending', p_guest_first_name, p_guest_last_name,
      p_request_id, p_time_window_minutes, p_seating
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

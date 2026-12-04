-- MESITA-5451 5c (MESITA-5502): the deploy window of 5b is over. The
-- pass-through view reservation_tickets goes, and reservation_write no longer
-- takes the old `state` key: every deployed function writes `status`.

-- contract-drop-ok: #5410
drop view public.reservation_tickets;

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

-- MESITA-5451 5a (MESITA-5500): the four call state machines and the place's
-- change proposal move out of reservation_tickets into their own tables.
-- Expand half: the 29 old columns stay, and a trigger mirrors every write old
-- code makes to them, so the functions deployed before this PR (writing the
-- old columns) and after it (writing these tables through reservation_write)
-- agree during the deploy window. The next PR drops the old columns.
--
-- reservation_calls: one row per reservation and kind, always four (the
-- trigger makes them on insert). Flat names the Edge Functions keep using:
--   attempt  · attempts_state→status call_attempts→attempts
--              attempts_planned→planned next_attempt_at→next_at
--              last_called_at→last_at last_conversation_id→conversation_id
--              attempts→log
--   callback · callback_state→status callback_attempts→attempts
--              callback_next_attempt_at→next_at callback_at→last_at
--              callback_conversation_id→conversation_id
--   notice   · notice_state→status notice_kind→subkind notice_attempts→attempts
--              notice_next_at→next_at notice_conversation_id→conversation_id
--   reminder · reminder_state→status reminder_attempts→attempts
--              reminder_at→next_at reminder_conversation_id→conversation_id
-- decision: last_call_state (one note per ticket, written by every leg)
-- becomes each call's `note`; the ticket's last note is the newest one.
--
-- reservation_changes: one row per proposal (a new proposal marks the open
-- one 'replaced'); the ticket's change is the newest row, none = no row.

create table public.reservation_calls (
  reservation_id uuid not null references public.reservation_tickets (id) on delete cascade,
  kind text not null check (kind = any (array['attempt', 'callback', 'notice', 'reminder'])),
  subkind text check (subkind is null or subkind = any (array['place_cancel', 'guest_cancel', 'change_declined'])),
  status text not null,
  attempts integer not null default 0 check (attempts >= 0),
  planned integer not null default 0 check (planned >= 0),
  next_at timestamptz,
  last_at timestamptz,
  conversation_id text,
  log jsonb not null default '[]'::jsonb,
  note text,
  updated_at timestamptz not null default now(),
  primary key (reservation_id, kind),
  constraint reservation_calls_status_check check (
    (kind = 'attempt' and status = any (array['idle', 'running', 'scheduled', 'answered', 'error', 'exhausted', 'cancelled']))
    or (kind = 'callback' and status = any (array['none', 'scheduled', 'ringing', 'calling', 'answered', 'failed', 'skipped']))
    or (kind = 'notice' and status = any (array['none', 'pending', 'scheduled', 'running', 'done', 'failed', 'skipped']))
    or (kind = 'reminder' and status = any (array['idle', 'scheduled', 'ringing', 'calling', 'answered', 'failed', 'skipped']))
  )
);
comment on table public.reservation_calls is
  'One reservation''s four call legs (attempt, callback, notice, reminder): MESITA-5451. Written only by reservation_write and, until the old columns go, reservation_calls_mirror.';

-- The one "due" index the per-minute cron reads (owed or parked legs).
create index reservation_calls_due_idx on public.reservation_calls (next_at)
  where status = any (array['scheduled', 'pending']);

create table public.reservation_changes (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservation_tickets (id) on delete cascade,
  status text not null check (status = any (array['proposed', 'accepted', 'declined', 'expired', 'replaced'])),
  reserved_at timestamptz,
  party_size smallint check (party_size is null or party_size between 1 and 10),
  note text check (note is null or char_length(note) <= 300),
  proposed_at timestamptz not null default now(),
  expires_at timestamptz,
  answered_at timestamptz,
  constraint reservation_changes_has_something check (status <> 'proposed' or reserved_at is not null or party_size is not null)
);
comment on table public.reservation_changes is
  'A place''s proposed change of a confirmed table (MESITA-4073); the newest row is the reservation''s change. MESITA-5451.';
create index reservation_changes_reservation_idx on public.reservation_changes (reservation_id, proposed_at desc);
create index reservation_changes_open_idx on public.reservation_changes (expires_at) where status = 'proposed';

-- EF-only, like reservation_tickets: RLS on, no policy, no client grants.
alter table public.reservation_calls enable row level security;
alter table public.reservation_changes enable row level security;
revoke all on public.reservation_calls from anon, authenticated;
revoke all on public.reservation_changes from anon, authenticated;

-- ── Copy ─────────────────────────────────────────────────────────────────
insert into public.reservation_calls
  (reservation_id, kind, subkind, status, attempts, planned, next_at, last_at, conversation_id, log, note, updated_at)
select t.id, k.kind, k.subkind, k.status, k.attempts, k.planned, k.next_at, k.last_at, k.conversation_id, k.log, k.note, t.updated_at
  from public.reservation_tickets t
  cross join lateral (values
    ('attempt', null::text, t.attempts_state, t.call_attempts, t.attempts_planned, t.next_attempt_at, t.last_called_at, t.last_conversation_id, t.attempts, t.last_call_state),
    ('callback', null, t.callback_state, t.callback_attempts, 0, t.callback_next_attempt_at, t.callback_at, t.callback_conversation_id, '[]'::jsonb, null),
    ('notice', t.notice_kind, t.notice_state, t.notice_attempts, 0, t.notice_next_at, null::timestamptz, t.notice_conversation_id, '[]'::jsonb, null),
    ('reminder', null, t.reminder_state, t.reminder_attempts, 0, t.reminder_at, null::timestamptz, t.reminder_conversation_id, '[]'::jsonb, null)
  ) as k(kind, subkind, status, attempts, planned, next_at, last_at, conversation_id, log, note);

insert into public.reservation_changes
  (reservation_id, status, reserved_at, party_size, note, proposed_at, expires_at, answered_at)
select t.id, t.change_state, t.change_reserved_at, t.change_party_size, t.change_note,
       coalesce(t.change_proposed_at, t.updated_at), t.change_expires_at, t.change_answered_at
  from public.reservation_tickets t
 where t.change_state <> 'none';

-- ── The mirror: old columns → new tables, for the deploy window ──────────
-- Old code writes the 29 columns; new code never does (it writes through
-- reservation_write), so a change to an old column is old code's. On insert
-- the four call rows are made from the new ticket's columns (their defaults
-- for new code). Only changed columns are copied, so a straggling old
-- instance cannot roll back a field new code wrote.
create function public.reservation_calls_mirror()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into reservation_calls (reservation_id, kind, subkind, status, attempts, planned, next_at, last_at, conversation_id, log, note)
    values
      (new.id, 'attempt', null, new.attempts_state, new.call_attempts, new.attempts_planned, new.next_attempt_at, new.last_called_at, new.last_conversation_id, new.attempts, new.last_call_state),
      (new.id, 'callback', null, new.callback_state, new.callback_attempts, 0, new.callback_next_attempt_at, new.callback_at, new.callback_conversation_id, '[]'::jsonb, null),
      (new.id, 'notice', new.notice_kind, new.notice_state, new.notice_attempts, 0, new.notice_next_at, null, new.notice_conversation_id, '[]'::jsonb, null),
      (new.id, 'reminder', null, new.reminder_state, new.reminder_attempts, 0, new.reminder_at, null, new.reminder_conversation_id, '[]'::jsonb, null)
    on conflict (reservation_id, kind) do nothing;
    if new.change_state <> 'none' then
      insert into reservation_changes (reservation_id, status, reserved_at, party_size, note, proposed_at, expires_at, answered_at)
      values (new.id, new.change_state, new.change_reserved_at, new.change_party_size, new.change_note,
              coalesce(new.change_proposed_at, now()), new.change_expires_at, new.change_answered_at);
    end if;
    return null;
  end if;

  if (new.attempts_state, new.call_attempts, new.attempts_planned, new.next_attempt_at, new.last_called_at, new.last_conversation_id, new.attempts, new.last_call_state)
     is distinct from
     (old.attempts_state, old.call_attempts, old.attempts_planned, old.next_attempt_at, old.last_called_at, old.last_conversation_id, old.attempts, old.last_call_state) then
    update reservation_calls c set
      status = case when new.attempts_state is distinct from old.attempts_state then new.attempts_state else c.status end,
      attempts = case when new.call_attempts is distinct from old.call_attempts then new.call_attempts else c.attempts end,
      planned = case when new.attempts_planned is distinct from old.attempts_planned then new.attempts_planned else c.planned end,
      next_at = case when new.next_attempt_at is distinct from old.next_attempt_at then new.next_attempt_at else c.next_at end,
      last_at = case when new.last_called_at is distinct from old.last_called_at then new.last_called_at else c.last_at end,
      conversation_id = case when new.last_conversation_id is distinct from old.last_conversation_id then new.last_conversation_id else c.conversation_id end,
      log = case when new.attempts is distinct from old.attempts then new.attempts else c.log end,
      note = case when new.last_call_state is distinct from old.last_call_state then new.last_call_state else c.note end,
      updated_at = now()
    where c.reservation_id = new.id and c.kind = 'attempt';
  end if;

  if (new.callback_state, new.callback_attempts, new.callback_next_attempt_at, new.callback_at, new.callback_conversation_id)
     is distinct from
     (old.callback_state, old.callback_attempts, old.callback_next_attempt_at, old.callback_at, old.callback_conversation_id) then
    update reservation_calls c set
      status = case when new.callback_state is distinct from old.callback_state then new.callback_state else c.status end,
      attempts = case when new.callback_attempts is distinct from old.callback_attempts then new.callback_attempts else c.attempts end,
      next_at = case when new.callback_next_attempt_at is distinct from old.callback_next_attempt_at then new.callback_next_attempt_at else c.next_at end,
      last_at = case when new.callback_at is distinct from old.callback_at then new.callback_at else c.last_at end,
      conversation_id = case when new.callback_conversation_id is distinct from old.callback_conversation_id then new.callback_conversation_id else c.conversation_id end,
      updated_at = now()
    where c.reservation_id = new.id and c.kind = 'callback';
  end if;

  if (new.notice_state, new.notice_kind, new.notice_attempts, new.notice_next_at, new.notice_conversation_id)
     is distinct from
     (old.notice_state, old.notice_kind, old.notice_attempts, old.notice_next_at, old.notice_conversation_id) then
    update reservation_calls c set
      status = case when new.notice_state is distinct from old.notice_state then new.notice_state else c.status end,
      subkind = case when new.notice_kind is distinct from old.notice_kind then new.notice_kind else c.subkind end,
      attempts = case when new.notice_attempts is distinct from old.notice_attempts then new.notice_attempts else c.attempts end,
      next_at = case when new.notice_next_at is distinct from old.notice_next_at then new.notice_next_at else c.next_at end,
      conversation_id = case when new.notice_conversation_id is distinct from old.notice_conversation_id then new.notice_conversation_id else c.conversation_id end,
      updated_at = now()
    where c.reservation_id = new.id and c.kind = 'notice';
  end if;

  if (new.reminder_state, new.reminder_attempts, new.reminder_at, new.reminder_conversation_id)
     is distinct from
     (old.reminder_state, old.reminder_attempts, old.reminder_at, old.reminder_conversation_id) then
    update reservation_calls c set
      status = case when new.reminder_state is distinct from old.reminder_state then new.reminder_state else c.status end,
      attempts = case when new.reminder_attempts is distinct from old.reminder_attempts then new.reminder_attempts else c.attempts end,
      next_at = case when new.reminder_at is distinct from old.reminder_at then new.reminder_at else c.next_at end,
      conversation_id = case when new.reminder_conversation_id is distinct from old.reminder_conversation_id then new.reminder_conversation_id else c.conversation_id end,
      updated_at = now()
    where c.reservation_id = new.id and c.kind = 'reminder';
  end if;

  if (new.change_state, new.change_reserved_at, new.change_party_size, new.change_note, new.change_proposed_at, new.change_expires_at, new.change_answered_at)
     is distinct from
     (old.change_state, old.change_reserved_at, old.change_party_size, old.change_note, old.change_proposed_at, old.change_expires_at, old.change_answered_at)
     and new.change_state <> 'none' then
    if new.change_state = 'proposed' and new.change_proposed_at is distinct from old.change_proposed_at then
      update reservation_changes set status = 'replaced', answered_at = coalesce(answered_at, now())
       where reservation_id = new.id and status = 'proposed';
      insert into reservation_changes (reservation_id, status, reserved_at, party_size, note, proposed_at, expires_at, answered_at)
      values (new.id, new.change_state, new.change_reserved_at, new.change_party_size, new.change_note,
              coalesce(new.change_proposed_at, now()), new.change_expires_at, new.change_answered_at);
    else
      update reservation_changes ch set
        status = new.change_state,
        reserved_at = new.change_reserved_at,
        party_size = new.change_party_size,
        note = new.change_note,
        expires_at = new.change_expires_at,
        answered_at = new.change_answered_at
      where ch.id = (select l.id from reservation_changes l where l.reservation_id = new.id
                      order by l.proposed_at desc, l.id desc limit 1);
    end if;
  end if;
  return null;
end;
$$;
create trigger reservation_calls_mirror after insert or update on public.reservation_tickets
  for each row execute function public.reservation_calls_mirror();

-- ── The write: one ticket across three tables, guarded, atomic ───────────
-- p_guards: [{t: row|attempt|callback|notice|reminder|change, c: column,
-- op: eq|neq|in|not_in|is_null|not_null|lt|lte, v: json}], every one must
-- hold against the current row (the ticket is locked first, so the check and
-- the write are one compare-and-swap). Returns false when a guard fails or
-- the ticket is gone. The parts carry table column names (the Edge door,
-- _shared/reservations/reservation-doc.ts, maps the flat ticket onto them).
create function public.reservation_guard_holds(p_doc jsonb, p_op text, p_col text, p_v jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case p_op
    when 'eq' then coalesce(p_doc -> p_col, 'null'::jsonb) = p_v
    when 'neq' then coalesce(p_doc -> p_col, 'null'::jsonb) <> p_v
    when 'in' then p_v @> jsonb_build_array(coalesce(p_doc -> p_col, 'null'::jsonb))
    when 'not_in' then not (p_v @> jsonb_build_array(coalesce(p_doc -> p_col, 'null'::jsonb)))
    when 'is_null' then coalesce(p_doc -> p_col, 'null'::jsonb) = 'null'::jsonb
    when 'not_null' then coalesce(p_doc -> p_col, 'null'::jsonb) <> 'null'::jsonb
    when 'lt' then (p_doc ->> p_col)::timestamptz < (p_v #>> '{}')::timestamptz
    when 'lte' then (p_doc ->> p_col)::timestamptz <= (p_v #>> '{}')::timestamptz
    else false
  end
$$;

create function public.reservation_write(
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
  v_t reservation_tickets;
  v_c reservation_calls;
  v_ch reservation_changes;
  v_g jsonb;
  v_doc jsonb;
  v_kind text;
  v_part jsonb;
begin
  select * into v_t from reservation_tickets where id = p_id for update;
  if not found then
    return false;
  end if;

  for v_g in select value from jsonb_array_elements(coalesce(p_guards, '[]'::jsonb)) loop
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
    if v_doc is null or not reservation_guard_holds(v_doc, v_g ->> 'op', v_g ->> 'c', v_g -> 'v') then
      return false;
    end if;
  end loop;

  -- Always runs, so every write stamps the ticket's updated_at, as before.
  v_t := jsonb_populate_record(v_t, coalesce(p_row, '{}'::jsonb));
  update reservation_tickets t set
      consumer_id = v_t.consumer_id,
      place_id = v_t.place_id,
      reserved_at = v_t.reserved_at,
      party_size = v_t.party_size,
      state = v_t.state,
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
  where t.id = p_id;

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

revoke all on function public.reservation_guard_holds(jsonb, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.reservation_write(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.reservation_guard_holds(jsonb, text, text, jsonb) to service_role;
grant execute on function public.reservation_write(uuid, jsonb, jsonb, jsonb, jsonb) to service_role;

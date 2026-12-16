-- MESITA-7158 — every reservation request of the month counts, and the
-- monthly number is Pato's to edit.
--
-- Pato, 2026-12-16: "Not 10 completed successfully, 10 reservation tickets a
-- month." reservation_insert_capped used to leave cancelled, declined,
-- unreachable and unresolved tickets out of the count, so a place's no gave
-- the slot back. Now every ticket the guest made this month counts, whatever
-- it became; only test bookings (is_test) stay out. A move updates the ticket
-- it moves, so it still costs nothing.
--
--   reservations_per_guest_month   10 a calendar month (Mexico City's), by the
--                                  guest's id. The number and the switch live
--                                  in app_limits beside the daily one, edited
--                                  on Admin › System › Limits.
--
-- limit_take never counts this key: the tickets themselves are the count.
-- consumer-reservation-create reads the number (_shared/reservations/
-- reservation-cap.ts) and passes it as p_cap, and the function counts and
-- inserts under one lock as before. window_seconds is there because the
-- column needs one; nothing reads it as a window, and the console says "per
-- calendar month". A refusal writes one app_limit_hits row, so the Limits
-- page shows it like any other limit's.
--
-- The signature does not change, so the functions live today keep working.
-- Idempotent: on conflict do nothing never puts back a number Pato changed.

insert into public.app_limits (key, max, window_seconds) values
  ('reservations_per_guest_month', 10, 2592000)
on conflict (key) do nothing;

create or replace function public.reservation_insert_capped(
  p_consumer_id uuid,
  p_place_id uuid,
  p_reference_code text,
  p_reserved_at timestamp with time zone,
  p_party_size integer,
  p_notes text,
  p_consumer_notify text,
  p_confirm_notify text,
  p_guest_first_name text,
  p_guest_last_name text,
  p_request_id uuid,
  p_time_window_minutes integer,
  p_seating text,
  p_month_start timestamp with time zone,
  p_cap integer,
  p_live_since timestamp with time zone,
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
    select count(*) into n
    from public.reservations
    where consumer_id = p_consumer_id
      and is_test = false
      and created_at >= p_month_start;
    if n >= p_cap then
      insert into public.app_limit_hits (key, subject)
      values ('reservations_per_guest_month', p_consumer_id::text);
      return jsonb_build_object('ok', false, 'code', 'reservation_limit_reached', 'limit', p_cap);
    end if;
  end if;

  begin
    insert into public.reservations (
      consumer_id, place_id, reference_code, reserved_at, party_size, notes,
      consumer_notify, confirm_notify, status, guest_first_name, guest_last_name,
      request_id, time_window_minutes, seating, is_test, consumer_phone
    ) values (
      p_consumer_id, p_place_id, p_reference_code, p_reserved_at, p_party_size, p_notes,
      p_consumer_notify, p_confirm_notify, 'pending', p_guest_first_name, p_guest_last_name,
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

comment on function public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text
) is
  'MESITA-4139: one guest lock, then the monthly cap, the live ticket at this place, and the insert. The cap counts every ticket the guest made since p_month_start, whatever it became (MESITA-7158); only is_test ones stay out. p_cap null lifts the cap; over it, one app_limit_hits row. p_is_test (MESITA-5921) stamps reservations.is_test: test mode was on when the booking was made. p_consumer_phone (MESITA-6192) is a callback number typed on an older build (null = the account''s). Service role only.';

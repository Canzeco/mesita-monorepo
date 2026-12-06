-- MESITA-6192 — the callback number rides in the booking's own insert.
--
-- reservation_insert_capped takes one more argument, p_consumer_phone
-- (default null), and writes it to reservations.consumer_phone in the insert.
-- It used to be written by a second update after the insert, which the call
-- engine's claim of the new row could overwrite. The old signature is dropped
-- in the same transaction, so there is never a moment without the function;
-- a caller that sends the old seventeen arguments keeps working through the
-- default. Rows already written stay as they are.

drop function if exists public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean
);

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

revoke all on function public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text
) from public, anon, authenticated;
grant execute on function public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text
) to service_role;

comment on function public.reservation_insert_capped(
  uuid, uuid, text, timestamptz, integer, text, text, text, text, text, uuid, integer, text, timestamptz, integer, timestamptz, boolean, text
) is
  'MESITA-4139: one guest lock, then the monthly cap (test bookings not counted), the live ticket at this place, and the insert. p_cap null lifts the cap. p_is_test (MESITA-5921) stamps reservations.is_test: test mode was on when the booking was made. p_consumer_phone (MESITA-6192) is the callback number of the guest, written in the same insert (null = none). Service role only.';

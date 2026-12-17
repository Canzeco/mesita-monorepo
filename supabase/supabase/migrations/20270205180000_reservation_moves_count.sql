-- MESITA-7258 — 10 reservations a month is the one guest limit, and a change
-- counts as one of them.
--
-- Pato, 2026-12-17: "just enable 10 reservations per month", "there should not
-- be consumer limit for reservation", "moving a table should not be free. it
-- counts as other".
--
--   reservation_month_used    the one count: the guest's tickets of the month,
--                             whatever they became, plus the changes they
--                             asked for. Test tickets stay out of both.
--   reservation_move_take     one change: counted and recorded under the
--                             guest's lock, the lock a booking takes, so a
--                             booking and a change cannot share the last one.
--   reservation_insert_capped counts with reservation_month_used.
--
-- A change is one app_limit_takes row of reservations_per_guest_month, with a
-- ref of its own; consumer-reservation-update deletes it when the change was
-- not written. limit_take never counts this key.
--
-- The daily limit, reservation_creates_per_guest_day, is retired. limit_take
-- allows a key with no row, so functions still running stay right.

delete from public.app_limit_takes where key = 'reservation_creates_per_guest_day';
delete from public.app_limit_hits where key = 'reservation_creates_per_guest_day';
delete from public.app_limits where key = 'reservation_creates_per_guest_day';

create or replace function public.reservation_month_used(p_consumer_id uuid, p_month_start timestamptz)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $function$
  select (
    (select count(*) from public.reservations
      where consumer_id = p_consumer_id and is_test = false and created_at >= p_month_start)
    + (select count(*) from public.app_limit_takes
      where key = 'reservations_per_guest_month' and subject = p_consumer_id::text and at >= p_month_start)
  )::integer;
$function$;

revoke all on function public.reservation_month_used(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.reservation_month_used(uuid, timestamptz) to service_role;
comment on function public.reservation_month_used(uuid, timestamptz) is
  'MESITA-7258: how many of the month''s reservations a guest has used: every ticket made since p_month_start, whatever it became, plus every change asked for. Test tickets stay out. Service role only.';

create or replace function public.reservation_move_take(
  p_consumer_id uuid,
  p_month_start timestamptz,
  p_cap integer,
  p_ref uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_consumer_id::text, 4139));
  if p_cap is not null and public.reservation_month_used(p_consumer_id, p_month_start) >= p_cap then
    insert into public.app_limit_hits (key, subject)
    values ('reservations_per_guest_month', p_consumer_id::text);
    return jsonb_build_object('ok', false, 'code', 'reservation_limit_reached', 'limit', p_cap);
  end if;
  insert into public.app_limit_takes (key, subject, ref)
  values ('reservations_per_guest_month', p_consumer_id::text, p_ref::text);
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.reservation_move_take(uuid, timestamptz, integer, uuid) from public, anon, authenticated;
grant execute on function public.reservation_move_take(uuid, timestamptz, integer, uuid) to service_role;
comment on function public.reservation_move_take(uuid, timestamptz, integer, uuid) is
  'MESITA-7258: one change to a reservation, counted against the month under the guest''s lock. Refused past p_cap with one app_limit_hits row; p_cap null counts and never refuses. Service role only.';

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

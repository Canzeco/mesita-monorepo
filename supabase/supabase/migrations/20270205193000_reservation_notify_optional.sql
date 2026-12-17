-- MESITA-7295: Mesita calls no guest (Pato 2026-12-17: "remove it. its zombie
-- now"), so the guest's notify choice is no longer an input. consumer_notify
-- and confirm_notify become optional on reservation_insert_capped: the edge
-- function stops passing them, and a ticket written without them is stored
-- as 'app'. MESITA-7296 drops the columns and these two parameters once no
-- deployed caller passes them (contract-drops, MESITA-5427).
--
-- Every later parameter gets a default too, as Postgres asks of a default
-- that is not last; every caller names all of them. Same signature, same
-- grants: create or replace keeps them.
--
-- Rollback: re-run the function from 20270205180000_reservation_moves_count.sql.

create or replace function public.reservation_insert_capped(
  p_consumer_id uuid,
  p_place_id uuid,
  p_reference_code text,
  p_reserved_at timestamp with time zone,
  p_party_size integer,
  p_notes text,
  p_consumer_notify text default null,
  p_confirm_notify text default null,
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
      consumer_notify, confirm_notify, status, guest_first_name, guest_last_name,
      request_id, time_window_minutes, seating, is_test, consumer_phone
    ) values (
      p_consumer_id, p_place_id, p_reference_code, p_reserved_at, p_party_size, p_notes,
      coalesce(p_consumer_notify, 'app'), coalesce(p_confirm_notify, 'app'), 'pending', p_guest_first_name, p_guest_last_name,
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
  'MESITA-4139: one guest lock, then the monthly cap, the live ticket at this place, and the insert. The cap counts every ticket the guest made since p_month_start, whatever it became (MESITA-7158); only is_test ones stay out. p_cap null lifts the cap; over it, one app_limit_hits row. p_is_test (MESITA-5921) stamps reservations.is_test: test mode was on when the booking was made. p_consumer_phone (MESITA-6192) is a callback number typed on an older build (null = the account''s). p_consumer_notify and p_confirm_notify are optional and read as app (MESITA-7295: Mesita calls no guest). Service role only.';

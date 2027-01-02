-- MESITA-8275: the limits of Mesita Go's Reservations door
-- (go.mesita.ai/reservations), which stays closed (`go_reservations` off).
-- Starting numbers, Pato's to change in Admin › Settings › Limits.
-- consumer-go-code-send takes the first; consumer-reservation-create takes
-- the other two, for a request from Go only. Every guest's own monthly cap
-- and every limit on sign-in codes stay as they are.
--
-- Rollback: delete these three rows.

insert into public.app_limits (key, max, window_seconds) values
  ('go_codes_per_address_hour', 10, 3600),
  ('go_reservations_per_day', 50, 86400),
  ('go_reservations_per_place_day', 5, 86400)
on conflict (key) do nothing;

-- MESITA-6606 — a daily limit on reservations a guest creates.
--
-- The monthly cap (reservation_insert_capped, MESITA-3958) does not count a
-- cancelled ticket, by design. But every create rings a place at once on a
-- paid ElevenLabs/Twilio call, so create → wait for the ring → cancel could
-- loop across any number of places. consumer-reservation-create takes one
-- slot of this limit just before the capped insert
-- (_shared/reservations/reservation-book.ts); the slot stays taken whatever
-- the ticket does later (cancelled, declined, unreachable), and is given
-- back only when the insert made no ticket.
--
--   reservation_creates_per_guest_day   5 a day (rolling 24 hours), by the
--                                       guest's id: more than the monthly
--                                       cap's free 3, so an honest guest
--                                       never meets it; a loop stops at 5.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('reservation_creates_per_guest_day', 5, 86400)
on conflict (key) do nothing;

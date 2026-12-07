# B. The place's side — one switch, one number

- Reserve is On only when **both** hold (`_shared/reservations/place-reservable.ts`; the place screen uses the same rule in `@mesita/place-profile`):
  - the switch, `place_profiles.reservations_enabled`, is not false, and
  - there is a number to dial: the Reservations phone (`reservation_target`), else Google's phone (`phone`).
- The owner flips the switch and sets the Reservations phone in **Business › Reservations** (`places/[id]/reservations/ReservationsPanel.tsx`); "Use Google's number" clears it.
- `reservation_channel` is a column that decides nothing. Clearing the number turns Reserve Off without touching the switch.
- **New places lean Off.** Create seeds the switch once (`_shared/reservations/infer-place-reservations.ts`): Google's own "reservable" answer when it gives one, else On with an OpenTable or Resy link, else the Create model's explicit yes, else Off. Most places are walk-in. After that the owner or operator decides.
- The doors that count refuse a place that is Off with 409 `reservations_off`, before anything is written: `consumer-reservation-create`, `consumer-reservation-update`, `agent-confirmer-reservation-confirm`.
- **Time zone:** each place has one, `place_profiles.timezone` (stamped by Create and Enrich from Google; without it, a guess from the longitude, then Mexico City). It is used for the time the guest picks, the date and hour the agents say, when calls may ring, retries, and the per-place daily call count (`_shared/core/local-time.ts`).

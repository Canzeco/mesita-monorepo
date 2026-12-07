# Reservations

- **reservation** — a guest holding a table (`reservations`). Requested by the guest in the app and placed by the **Reservationist** on the phone. No bonus and no credit, deliberately. An event RSVP would be a reservation too. The guest's reservations live on the **Bookings** tab. In production the calls go to a test number (MESITA-5567)
- **monthly cap** — reservation requests per calendar month by Plan: **Free 3**, **Mesita One 10** (`RESERVATION_CAP_BY_PLAN`, `_shared/reservations/reservation-cap.ts`), or an operator's per-guest override (`monthlyReservationCap`)
- **Plan** — the guest's: **Free · Mesita One**, on Me › Plan (`/me/plan`)
- **Mesita One** — the guest's paid Plan, US\$1 a month through Stripe Subscriptions; it lifts the monthly cap. The stored value is `premium`, and code keeps Pro (`ProOffer`, `already_pro`, `?pro=1`). **Pro** means only a place's Premier plan, never the guest's

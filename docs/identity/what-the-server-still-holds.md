# C. What the server still holds

Nothing beyond §A. The Second Stage identity machinery went with MESITA-2090 (#2117), MESITA-2091 (#2124) and MESITA-2145 (#2141): classes, the doors recompute, Diamond's invite PINs and their EFs, the old `consumers.plan` and the subscription EF, `stripe_customer_id`, the privacy flags and `consumers.country`. The monthly reservation cap reads the plan and the operator override (`monthlyReservationCap()` in `_shared/reservation-cap.ts`: Free 3, Mesita One 10 per month since MESITA-5135, 📞 Reservations).

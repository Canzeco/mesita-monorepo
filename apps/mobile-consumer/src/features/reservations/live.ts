import { useQueryClient } from "@tanstack/react-query";

import { LIVE, useLiveEvent } from "@/lib/realtime";

// BOOKINGS IS LIVE (MESITA-5814, the web's MESITA-5800): the server tells the
// guest's channel `{ kind: "reservation", id }` whenever a reservation's shown
// status can change (its stored status, a booking call starting or ending).
// The root layout mounts this once: the kept list is read again, so Bookings,
// an open reservation and the reserve screen (all one read, RESERVATIONS_KEY)
// draw the server's answer with no pull. After time away (`resync`) it reads
// again once. With the flag off nothing is heard and the reads are as before.

const RESERVATIONS_KEY = ["reservations"] as const;

export function useReservationsLive(): void {
  const client = useQueryClient();
  useLiveEvent(LIVE.reservation, () => {
    void client.invalidateQueries({ queryKey: RESERVATIONS_KEY });
  });
}

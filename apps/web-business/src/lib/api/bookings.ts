"use server";

// Activity › Reservations (MESITA-7413): the tables guests booked through
// Mesita. A server action over business-place-reservations-list.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { MonitorPeriod } from "@/lib/monitor-period";
import type { BookingCursor, BookingsPage } from "@/lib/bookings";

export async function listBookings(placeId: string, period: MonitorPeriod | null, before: BookingCursor = null): Promise<Result<BookingsPage>> {
  const r = await efInvoke<BookingsPage>("business-place-reservations-list", {
    place_id: placeId,
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
  });
  if (!r.ok) return fail(r);
  const { rows, next, total, timezone } = r.data;
  return { ok: true, data: { rows: rows ?? [], next: next ?? null, total: total ?? null, timezone } };
}

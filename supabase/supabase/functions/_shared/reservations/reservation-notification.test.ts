// Run: deno test supabase/functions/_shared/reservations/reservation-notification.test.ts
//
// The row Me › Notifications renders. The guest app shows reservation rows by
// kind and reads place_name / place_photo_url off the
// payload, so those are what these pin — plus the best-effort rule: a failed
// insert must never throw into the reservation run that recorded the outcome.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { RESERVATION_NOTIFICATION_KINDS } from "../notifications/consumer-notification.ts";
import {
  notifyReservationOutcome,
  type ReservationNotice,
  reservationNotificationRow,
} from "./reservation-notification.ts";

/** app_config row 1 as readPushSwitches reads it (notifications/policy.ts). */
function switchesRow(switches: Record<string, unknown>) {
  return {
    select: () => ({
      eq: () => ({ maybeSingle: () => Promise.resolve({ data: { notifications_config: switches }, error: null }) }),
    }),
  };
}

const NOTICE: ReservationNotice = {
  consumerId: "c1",
  reservationId: "r1",
  referenceCode: "12345678",
  outcome: "confirmed",
  placeName: "Café Central",
  placePhotos: ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"],
};

Deno.test("row: a kind Me › Notifications renders, with the place's name and first photo", () => {
  const row = reservationNotificationRow(NOTICE);
  assertEquals(
    (RESERVATION_NOTIFICATION_KINDS as readonly string[]).includes(row.kind),
    true,
  );
  assertEquals(row, {
    consumer_id: "c1",
    kind: "reservation",
    payload: {
      reservation_id: "r1",
      outcome: "confirmed",
      reference_code: "12345678",
      place_name: "Café Central",
      place_photo_url: "https://cdn.example/a.jpg",
    },
  });
});

Deno.test("row: no name, the unnamed sentinel, or no photo leaves the key out", () => {
  for (const placeName of [null, "", "  ", "(unnamed)"]) {
    const row = reservationNotificationRow({ ...NOTICE, placeName, placePhotos: [] });
    assertEquals("place_name" in row.payload, false, String(placeName));
    assertEquals("place_photo_url" in row.payload, false);
  }
  const noCode = reservationNotificationRow({ ...NOTICE, referenceCode: null, placePhotos: null });
  assertEquals("reference_code" in noCode.payload, false);
  assertEquals("place_photo_url" in noCode.payload, false);
});

Deno.test("notify: an insert error or a throw is swallowed", async () => {
  const failing = {
    from: () => ({ insert: () => Promise.resolve({ error: { message: "42703" } }) }),
  } as unknown as SupabaseClient;
  const throwing = {
    from: () => {
      throw new Error("network");
    },
  } as unknown as SupabaseClient;
  const quiet = console.error;
  console.error = () => {};
  try {
    await notifyReservationOutcome(failing, NOTICE);
    await notifyReservationOutcome(throwing, NOTICE);
  } finally {
    console.error = quiet;
  }
});

Deno.test("notify: inserts exactly the row", async () => {
  const inserted: unknown[] = [];
  const admin = {
    from: (table: string) => {
      // The push that follows the row: its switch is on, no device to send to.
      if (table === "app_config") return switchesRow({});
      if (table === "consumer_push_tokens") {
        return { select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) };
      }
      assertEquals(table, "consumer_notifications");
      return {
        insert: (row: unknown) => {
          inserted.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
  await notifyReservationOutcome(admin, { ...NOTICE, outcome: "declined" });
  // The row, plus the id its push is keyed by (MESITA-5638).
  const { id, ...row } = inserted[0] as Record<string, unknown>;
  assertEquals(inserted.length, 1);
  assertEquals(row, { ...reservationNotificationRow({ ...NOTICE, outcome: "declined" }) });
  assertEquals(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(String(id)), true);
});

// No row, no push (MESITA-5621): the phone never shows an outcome
// Me › Notifications does not hold.
Deno.test("notify: the push follows a written row, and a row that failed is not pushed", async () => {
  const claims: Record<string, unknown>[] = [];
  const rowIds: unknown[] = [];
  const run = async (insertError: { message: string } | null, switches: Record<string, unknown> = {}) => {
    const touched: string[] = [];
    const admin = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        touched.push(`rpc:${fn}`);
        claims.push(args);
        return Promise.resolve({ data: false, error: null });
      },
      from: (table: string) => {
        touched.push(table);
        if (table === "app_config") return switchesRow(switches);
        if (table === "consumer_push_tokens") {
          return {
            select: () => ({ eq: () => Promise.resolve({ data: [{ token: "ExponentPushToken[x]" }], error: null }) }),
          };
        }
        return {
          insert: (row: { id?: unknown }) => {
            rowIds.push(row.id);
            return Promise.resolve({ error: insertError });
          },
        };
      },
    } as unknown as SupabaseClient;
    const quiet = console.error;
    console.error = () => {};
    try {
      await notifyReservationOutcome(admin, NOTICE);
    } finally {
      console.error = quiet;
    }
    return touched;
  };
  // Written: the sender reads the switch, the guest's devices, and asks for the claim.
  assertEquals(await run(null), [
    "consumer_notifications",
    "app_config",
    "consumer_push_tokens",
    "rpc:consumer_push_event_claim",
  ]);
  // The claim is for the row just written, by its id (MESITA-5638), named by
  // its switch and its reservation (MESITA-5723).
  assertEquals(typeof rowIds[0], "string");
  assertEquals(claims, [{
    p_notification_id: rowIds[0],
    p_event_type: "reservation_finished",
    p_subject_id: NOTICE.reservationId,
  }]);
  // Not written: the sender is never reached, so no try is used and nothing is sent.
  assertEquals(await run({ message: "42703" }), ["consumer_notifications"]);

  // MESITA-5723 acceptance: with "Reservation finished" off, a confirmed
  // reservation still writes its row, and no push is sent: no device is read
  // and no try is taken.
  claims.length = 0;
  assertEquals(await run(null, { reservation_finished: false }), ["consumer_notifications", "app_config"]);
  assertEquals(claims, []);
  // Another event type's switch does not silence this one.
  assertEquals(await run(null, { reservation_made: false, reservation_needs_answer: false }), [
    "consumer_notifications",
    "app_config",
    "consumer_push_tokens",
    "rpc:consumer_push_event_claim",
  ]);
});

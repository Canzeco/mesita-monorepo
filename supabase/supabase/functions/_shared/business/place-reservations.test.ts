import { assertEquals } from "jsr:@std/assert@1";
import { listPlaceReservations } from "./place-reservations.ts";

// What one place may read of its guests' tables (MESITA-7413): only its own,
// never a test ticket, and no guest id in the answer.
Deno.test("a place reads its own tables and no member id", async () => {
  const asked: string[] = [];
  const row = {
    id: "11111111-1111-4111-8111-111111111111",
    reserved_at: "2099-01-01T20:00:00Z",
    party_size: 2,
    state: "confirmed",
    reference_code: "ABC",
    notes: " ",
    guest_first_name: "Ana",
    guest_last_name: null,
    consumer_id: "member",
    created_at: "2026-12-18T00:00:00Z",
  };
  const admin = {
    from(table: string) {
      const q: Record<string, unknown> = {
        eq: (c: string, v: unknown) => (asked.push(`${table}.${c}=${v}`), q),
        then: (ok: (r: unknown) => unknown) => ok({ data: table === "reservations" ? [row] : [], error: null, count: 1 }),
      };
      for (const m of ["select", "gte", "or", "order", "limit", "in"]) q[m] = () => q;
      return q;
    },
  };
  // deno-lint-ignore no-explicit-any
  const res = await listPlaceReservations(admin as any, { placeId: "p1", timezone: null, since: null, before: null });
  const body = await res.json();
  assertEquals(asked, ["reservations.place_id=p1", "reservations.is_test=false"]);
  assertEquals(body.total, 1);
  assertEquals(body.next, null);
  assertEquals(body.rows[0].name, "Ana");
  assertEquals(body.rows[0].notes, null);
  assertEquals(body.rows[0].ticket_status, "confirmed");
  assertEquals("consumer_id" in body.rows[0], false);
});

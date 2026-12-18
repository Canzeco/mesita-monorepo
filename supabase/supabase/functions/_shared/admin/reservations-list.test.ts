import { assertEquals } from "jsr:@std/assert@1";
import { readReservationListFilter } from "./reservations-list.ts";

// The filter reaches a PostgREST `or` string, so a value that is not a uuid
// or a timestamp must never get there (MESITA-7325).
Deno.test("admin reservations filter: only a uuid and a timestamp pass", () => {
  const id = "0e293474-c832-4528-a095-81ef71a78673";
  assertEquals(readReservationListFilter({}), { consumerId: null, before: null });
  assertEquals(readReservationListFilter({ consumer_id: id, before: { created_at: "2026-12-17T10:00:00.123+00:00", id } }), {
    consumerId: id,
    before: { created_at: "2026-12-17T10:00:00.123+00:00", id },
  });
  assertEquals("error" in readReservationListFilter({ consumer_id: "x" }), true);
  assertEquals("error" in readReservationListFilter({ before: { created_at: '2026-12-17",id.neq."', id } }), true);
  assertEquals("error" in readReservationListFilter({ before: { created_at: "2026-12-17T10:00:00Z", id: "1),or(id.neq.1" } }), true);
});

import { assertEquals } from "jsr:@std/assert@1";
import { readTicketsRequest } from "./tickets-list.ts";

// The cursor reaches a PostgREST `or` string, so nothing but a timestamp and
// an id may pass (MESITA-7412).
Deno.test("admin tickets request: a list, and a cursor of a timestamp and an id", () => {
  const id = "0e293474-c832-4528-a095-81ef71a78673";
  const at = "2026-12-17T10:00:00.123+00:00";
  const refused = (b: unknown) => assertEquals("error" in readTicketsRequest(b), true);
  assertEquals(readTicketsRequest({ list: "visits" }), { list: "visits", before: null, payoutsBefore: null });
  assertEquals(readTicketsRequest({ list: "gifts", before: { at, id } }), { list: "gifts", before: { at, id }, payoutsBefore: null });
  assertEquals(readTicketsRequest({ list: "views", before: { at, id: 42 } }), { list: "views", before: { at, id: "42" }, payoutsBefore: null });
  assertEquals(readTicketsRequest({ list: "payouts", before: "po_1a" }), { list: "payouts", before: null, payoutsBefore: "po_1a" });
  refused({});
  refused({ list: "payments" });
  refused({ list: "views", before: { at, id } });
  refused({ list: "visits", before: { at, id: "1),or(id.neq.1" } });
  refused({ list: "visits", before: { at: '2026-12-17",id.neq."', id } });
  refused({ list: "visits", before: "po_1a" });
  refused({ list: "payouts", before: { at, id } });
});

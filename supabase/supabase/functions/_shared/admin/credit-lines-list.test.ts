import { assertEquals } from "jsr:@std/assert@1";
import { placeClosedRow } from "./credit-lines-list.ts";

// All places reads a closed place as closed (MESITA-5735): when, by whom, why.
Deno.test("placeClosedRow: an open place is null; a closed one names its closer", () => {
  const emails = new Map([["u1", "pato@mesita.app"]]);
  assertEquals(placeClosedRow(null, emails), null);
  assertEquals(placeClosedRow({ id: "p", closed_at: null, closed_by: null, closed_note: null }, emails), null);
  assertEquals(
    placeClosedRow({ id: "p", closed_at: "2026-12-05T00:00:00Z", closed_by: "u1", closed_note: "Closed for good." }, emails),
    { at: "2026-12-05T00:00:00Z", by_email: "pato@mesita.app", note: "Closed for good." },
  );
  assertEquals(placeClosedRow({ id: "p", closed_at: "2026-12-05T00:00:00Z", closed_by: "gone", closed_note: "x" }, emails)?.by_email, null);
});

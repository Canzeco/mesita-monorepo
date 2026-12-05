// MESITA-5579: closing a place needs a place and a note; each refusal the
// close answers has its status (an unwanted write guard: a close never runs
// without the reason Mesita stopped the place's sales).

import { assertEquals } from "jsr:@std/assert@1";
import { closeRefusalStatus, parseClosePlace, parseReopenPlace, reopenPlace } from "./place-closure.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";

const PLACE = "00000000-0000-4000-8000-000000015579";

Deno.test("parseClosePlace: a place and a trimmed note make a close", () => {
  assertEquals(parseClosePlace({ place_id: PLACE, note: "  Shut for good " }), { placeId: PLACE, note: "Shut for good" });
});

Deno.test("parseClosePlace: no place, no note, a blank note or a long one is refused", () => {
  assertEquals(parseClosePlace({ note: "x" }), { code: "bad_request", error: "place_id is required" });
  assertEquals(parseClosePlace({ place_id: PLACE }), { code: "note_required", error: "Write a note saying why the place is closed" });
  assertEquals((parseClosePlace({ place_id: PLACE, note: "   " }) as { code: string }).code, "note_required");
  assertEquals((parseClosePlace({ place_id: PLACE, note: 5 }) as { code: string }).code, "bad_request");
  assertEquals((parseClosePlace({ place_id: PLACE, note: "x".repeat(501) }) as { code: string }).code, "bad_request");
});

Deno.test("closeRefusalStatus: not_found 404, already_closed and not_closed 409, the rest 400", () => {
  assertEquals(
    [closeRefusalStatus("not_found"), closeRefusalStatus("already_closed"), closeRefusalStatus("not_closed"), closeRefusalStatus("note_required")],
    [404, 409, 409, 400],
  );
});

// MESITA-5906: reopening is explicit, needs a note, and never runs on a bad body.
Deno.test("parseReopenPlace: a place and a note; no note or no place is refused", () => {
  assertEquals(parseReopenPlace({ place_id: PLACE, note: " Back " }), { placeId: PLACE, note: "Back" });
  assertEquals((parseReopenPlace({ place_id: PLACE }) as { code: string }).code, "note_required");
  assertEquals((parseReopenPlace({ note: "x" }) as { code: string }).code, "bad_request");
});

Deno.test("reopenPlace: a bad body calls nothing; the RPC's not_closed is 409; a reopen is logged with its note", async () => {
  const none = fakeAdmin({ rpc: () => ({ data: { ok: true } }) });
  assertEquals((await reopenPlace(none.client, { id: PLACE }, { place_id: PLACE }, "t")).status, 400);
  assertEquals(none.rpcs.length, 0);

  const open = fakeAdmin({ rpc: () => ({ data: { ok: false, code: "not_closed" } }) });
  const refused = await reopenPlace(open.client, { id: PLACE }, { place_id: PLACE, note: "x" }, "t");
  assertEquals(refused.status, 409);
  assertEquals((await refused.json()).code, "not_closed");

  const closed = fakeAdmin({
    rpc: () => ({ data: { ok: true, place_id: PLACE, was_closed_at: "2026-12-05T10:00:00Z", admin_vouchers_off: true, admin_pay_off: true } }),
    table: () => ({ data: null }),
  });
  const res = await reopenPlace(closed.client, { id: PLACE }, { place_id: PLACE, note: "Back" }, "t");
  assertEquals(res.status, 200);
  assertEquals((await res.json()).admin_pay_off, true);
  assertEquals(closed.rpcs[0].name, "admin_reopen_place");
  assertEquals(closed.rpcs[0].args, { p_place_id: PLACE, p_admin: PLACE, p_note: "Back" });
  const event = closed.ops.find((o) => o.table === "admin_operator_events");
  assertEquals((event?.payload as { detail: Record<string, unknown> }).detail, { action: "reopen_place", note: "Back", was_closed_at: "2026-12-05T10:00:00Z" });
});

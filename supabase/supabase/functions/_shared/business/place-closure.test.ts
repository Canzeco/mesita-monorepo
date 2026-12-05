// MESITA-5579: closing a place needs a place and a note; each refusal the
// close answers has its status (an unwanted write guard: a close never runs
// without the reason Mesita stopped the place's sales).

import { assertEquals } from "jsr:@std/assert@1";
import { closeRefusalStatus, parseClosePlace } from "./place-closure.ts";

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

Deno.test("closeRefusalStatus: not_found 404, already_closed 409, the rest 400", () => {
  assertEquals([closeRefusalStatus("not_found"), closeRefusalStatus("already_closed"), closeRefusalStatus("note_required")], [404, 409, 400]);
});

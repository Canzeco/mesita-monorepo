// MESITA-7726 — business-payments-get's `special` block: what a place reads
// of Mesita Capital.
//
// What a failure here would cost: a Mesita Capital bar that hides credit in
// use, a purchase's bank reference leaving Admin, or a new owner working out
// what Mesita paid the former one.

import { assertEquals } from "jsr:@std/assert@1";
import { capitalUseFrom } from "./payments-capital.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";
const OWNER = "44444444-4444-4444-8444-444444444444";
const FORMER = "55555555-5555-4555-8555-555555555555";

Deno.test("special use: capacity in use is everything that takes it, and only numbers leave", () => {
  const answer = {
    ok: true,
    places: [
      { place_id: "other", limit_cents: 1, linked_owed_cents: 1, in_flight_cents: 1, open_face_cents: 1 },
      { place_id: PLACE, limit_cents: 40_000_00, linked_owed_cents: 5_000_00, in_flight_cents: 266_66, open_face_cents: 14_000_00 },
    ],
    advances: [
      { place_id: PLACE, status: "closed", paid_reference: "SPEI 123", payee_owner_id: FORMER, remaining_face_cents: 9_000_00 },
      { place_id: PLACE, status: "paused", paid_reference: "SPEI 456", payee_owner_id: OWNER, remaining_face_cents: 14_000_00 },
      { place_id: "other", status: "selling" },
    ],
  };
  const use = capitalUseFrom(answer, PLACE, "mxn", OWNER);
  // The closed advance paid to a former owner sells nothing: it hides nothing.
  assertEquals(use, { capacity: { limit_cents: 40_000_00, used_cents: 19_266_66, currency: "MXN" }, capacity_partial: null, former_owner: false });
  assertEquals(JSON.stringify(use).includes("SPEI"), false, "no bank reference");
  assertEquals(capitalUseFrom({ places: [], advances: [] }, PLACE, "mxn", OWNER), null);
  assertEquals(capitalUseFrom(null, PLACE, "mxn", OWNER), null);
});

// MESITA-7792. What a failure here would cost: a new owner working out what
// Mesita paid the former one. The face an open advance may still sell is
// twice what was paid by default, and it was inside "in use" and "N left".
Deno.test("special use: an open advance paid to another owner leaves no figure it can be worked out from", () => {
  // Mesita paid the former owner MX$7,000 for a face of MX$14,000; MX$3,000.14
  // of it sold. The owner now has one of their own with MX$2,000 left.
  const place = { place_id: PLACE, limit_cents: 40_000_00, linked_owed_cents: 5_000_00, in_flight_cents: 266_66, open_face_cents: 12_999_86 };
  const theirs = { place_id: PLACE, status: "selling", payee_owner_id: FORMER, paid_cents: 7_000_00, face_cents: 14_000_00, sold_cents: 3_000_14, remaining_face_cents: 10_999_86 };
  const mine = { place_id: PLACE, status: "selling", payee_owner_id: OWNER, paid_cents: 1_000_00, face_cents: 2_000_00, sold_cents: 0, remaining_face_cents: 2_000_00 };
  const answer = { places: [place], advances: [theirs, mine] };

  const use = capitalUseFrom(answer, PLACE, "mxn", OWNER)!;
  assertEquals(use.capacity, null, "no whole figure");
  // The food owed, the credit being paid for and the owner's own advance: nothing else.
  assertEquals(use.capacity_partial, { limit_cents: 40_000_00, used_cents: 5_000_00 + 266_66 + 2_000_00, currency: "MXN" });
  assertEquals(use.former_owner, true);
  const sent = JSON.stringify(use);
  for (const secret of [10_999_86, 12_999_86, 14_000_00, 7_000_00, 3_000_14, 5_266_66 + 12_999_86]) {
    assertEquals(sent.includes(String(secret)), false, `${secret} never leaves`);
  }

  // To the owner who was paid, everything, as before.
  const paid = capitalUseFrom(answer, PLACE, "mxn", FORMER)!;
  assertEquals(paid.capacity_partial, { limit_cents: 40_000_00, used_cents: 5_000_00 + 266_66 + 10_999_86, currency: "MXN" }, "the other advance is not theirs either");
  const own = capitalUseFrom({ places: [place], advances: [{ ...theirs, payee_owner_id: OWNER }, mine] }, PLACE, "mxn", OWNER)!;
  assertEquals([own.capacity, own.capacity_partial, own.former_owner], [{ limit_cents: 40_000_00, used_cents: 18_266_52, currency: "MXN" }, null, false]);

  // Nobody's: a place with no owner (or an owner that could not be read), and
  // an advance whose payee is missing. Paused and sold out still count as open.
  assertEquals(capitalUseFrom(answer, PLACE, "mxn", null)!.capacity_partial?.used_cents, 5_266_66);
  for (const status of ["paused", "sold_out"]) {
    const u = capitalUseFrom({ places: [place], advances: [{ ...theirs, status, payee_owner_id: undefined }] }, PLACE, "mxn", OWNER)!;
    assertEquals([u.capacity, u.former_owner], [null, true], status);
  }
});

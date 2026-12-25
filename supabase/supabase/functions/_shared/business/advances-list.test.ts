// MESITA-7762, MESITA-7767: what a place reads of the money Mesita paid it
// ahead. Money: an amount paid to one owner is never shown to another.

import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { listPlaceAdvances } from "./advances-list.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const OWNER = "33333333-3333-4333-8333-333333333333";
const FORMER = "44444444-4444-4444-8444-444444444444";

const advance = (id: string, created_at: string, payee_owner_id: string) => ({
  id, payee_owner_id, paid_cents: 1_000_000, face_cents: 2_000_000, sold_cents: 26_666, currency: "mxn", status: "selling", created_at,
});
const world = (over: Record<string, FakeResult> = {}) =>
  fakeAdmin({
    table: (op: FakeOp) =>
      over[op.table] ?? ({
        place_members: { data: { consumer_id: OWNER } },
        // "late" was recorded after this owner took the place, and paid to the
        // one before: the date says nothing about who was paid.
        special_advances: { data: [advance("late", "2027-03-05T00:00:00Z", FORMER), advance("new", "2027-03-02T00:00:00Z", OWNER), advance("old", "2027-01-02T00:00:00Z", FORMER)] },
      } as Record<string, FakeResult>)[op.table],
    rpc: () => ({ data: null }),
  });
const ask = (admin: ReturnType<typeof world>) => listPlaceAdvances(admin.client, { placeId: PLACE, livemode: true, timezone: "America/Mexico_City" });
const hidden = { paid_cents: null, face_cents: null, sold_cents: null, currency: "MXN", status: "selling" };

Deno.test("an owner reads the amounts of the advances paid to them, and no figure of one paid to another owner, whenever it was recorded", async () => {
  const admin = world();
  const body = await (await ask(admin)).json();
  assertEquals(body.advances, [
    { id: "late", recorded_at: "2027-03-05T00:00:00Z", ...hidden },
    { id: "new", recorded_at: "2027-03-02T00:00:00Z", paid_cents: 1_000_000, face_cents: 2_000_000, sold_cents: 26_666, currency: "MXN", status: "selling" },
    { id: "old", recorded_at: "2027-01-02T00:00:00Z", ...hidden },
  ]);
  // Nothing of a hidden row lets the amount be worked out: no number at all.
  for (const row of body.advances.filter((a: { id: string }) => a.id !== "new")) {
    assertEquals(Object.values(row).filter((v) => typeof v === "number"), []);
  }
  const op = (t: string) => admin.ops.find((o) => o.table === t)!;
  assertEquals(op("special_advances").filters, { place_id: PLACE, livemode: true });
  assertEquals(/reference|reason|created_by|stripe/.test(op("special_advances").columns ?? ""), false);
  // The payee is the stored one: no signature and no date is read to guess it.
  assertEquals(admin.ops.some((o) => o.table === "loyalty_cards_contracts"), false);
});

Deno.test("a place with no owner reads no amount; a failed read is an error, never an empty list", async () => {
  const body = await (await ask(world({ place_members: { data: null } }))).json();
  assertEquals(body.advances.map((a: Record<string, unknown>) => [a.paid_cents, a.face_cents, a.sold_cents]), [[null, null, null], [null, null, null], [null, null, null]]);
  for (const table of ["place_members", "special_advances"]) {
    assertEquals((await ask(world({ [table]: { error: { message: "down" } } }))).status, 500, table);
  }
});

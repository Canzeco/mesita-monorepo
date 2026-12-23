// MESITA-7762: what a place reads of the money Mesita paid it ahead.

import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { listPlaceAdvances } from "./advances-list.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";

const advance = (id: string, created_at: string) => ({
  id, commerce_account_id: ACCOUNT, paid_cents: 1_000_000, face_cents: 2_000_000, sold_cents: 26_666, currency: "mxn", status: "selling", created_at,
});
const world = (over: Record<string, FakeResult> = {}) =>
  fakeAdmin({
    table: (op: FakeOp) =>
      over[op.table] ?? ({
        place_members: { data: { consumer_id: OWNER } },
        special_advances: { data: [advance("new", "2027-03-02T00:00:00Z"), advance("old", "2027-01-02T00:00:00Z")] },
        // This owner signed on 1 February: January's was paid to the one before.
        loyalty_cards_contracts: { data: [{ commerce_account_id: ACCOUNT, signed_at: "2027-02-01T00:00:00Z", ended_at: null }] },
      } as Record<string, FakeResult>)[op.table],
    rpc: () => ({ data: null }),
  });
const ask = (admin: ReturnType<typeof world>) => listPlaceAdvances(admin.client, { placeId: PLACE, livemode: true, timezone: "America/Mexico_City" });

Deno.test("every advance is listed; the amount paid to a former owner is not; no reference or reason is read", async () => {
  const admin = world();
  const body = await (await ask(admin)).json();
  const row = { face_cents: 2_000_000, sold_cents: 26_666, currency: "MXN", status: "selling" };
  assertEquals(body.advances, [
    { id: "new", recorded_at: "2027-03-02T00:00:00Z", paid_cents: 1_000_000, ...row },
    { id: "old", recorded_at: "2027-01-02T00:00:00Z", paid_cents: null, ...row },
  ]);
  const op = (t: string) => admin.ops.find((o) => o.table === t)!;
  assertEquals(op("special_advances").filters, { place_id: PLACE, livemode: true });
  assertEquals(/reference|reason|created_by/.test(op("special_advances").columns ?? ""), false);
  assertEquals(op("loyalty_cards_contracts").filters, { place_id: PLACE, owner_id: OWNER });
});

Deno.test("a place with no owner reads no amount; a failed read is an error, never an empty list", async () => {
  const body = await (await ask(world({ place_members: { data: null } }))).json();
  assertEquals(body.advances.map((a: { paid_cents: number | null }) => a.paid_cents), [null, null]);
  for (const table of ["place_members", "special_advances", "loyalty_cards_contracts"]) {
    assertEquals((await ask(world({ [table]: { error: { message: "down" } } }))).status, 500, table);
  }
});

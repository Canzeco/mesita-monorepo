// MESITA-7762: whose forward sales Payouts shows, and to whom.

import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { readFromMesita } from "./payouts-from-mesita.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";

const advance = (id: string, created_at: string) => ({
  id, commerce_account_id: ACCOUNT, paid_cents: 1_000_000, face_cents: 2_000_000, sold_cents: 26_666,
  currency: "mxn", status: "selling", created_at, paid_reference: "SPEI-SECRET", closed_reason: "SECRET",
});

function world(gate: boolean, over: Record<string, FakeResult> = {}) {
  return fakeAdmin({
    table: (op: FakeOp) =>
      over[op.table] ?? ({
        app_config: { data: { feature_flags: { special_vouchers: gate }, money_config: { collect_special_share: gate } } },
        place_members: { data: { consumer_id: OWNER } },
        special_advances: { data: [advance("new", "2027-03-02T00:00:00Z"), advance("old", "2027-01-02T00:00:00Z")] },
        // The owner signed on 1 February: January's was the former owner's.
        loyalty_cards_contracts: { data: [{ commerce_account_id: ACCOUNT, signed_at: "2027-02-01T00:00:00Z", ended_at: null }] },
      } as Record<string, FakeResult>)[op.table],
    rpc: () => ({ data: null }),
  });
}
const ask = (admin: ReturnType<typeof world>, marker: unknown = true, since: Date | null = null) =>
  readFromMesita(admin.client, { placeId: PLACE, livemode: true, marker, since });

Deno.test("nothing is answered or read without the marker, or with the gate off", async () => {
  const unasked = world(true);
  assertEquals(await ask(unasked, false), undefined);
  assertEquals(unasked.ops, []);
  const off = world(false);
  assertEquals(await ask(off), undefined);
  assertEquals(off.ops.map((o) => o.table).filter((t) => t !== "app_config"), []);
});

Deno.test("the owner reads only what was recorded under their own signature, with no reference or reason", async () => {
  const admin = world(true);
  assertEquals(await ask(admin, true, new Date("2026-12-01T00:00:00Z")), [{
    id: "new", recorded_at: "2027-03-02T00:00:00Z", paid_cents: 1_000_000, face_cents: 2_000_000, sold_cents: 26_666, currency: "MXN", status: "selling",
  }]);
  const op = (t: string) => admin.ops.find((o) => o.table === t)!;
  assertEquals(op("special_advances").filters, { place_id: PLACE, livemode: true, "created_at:gte": "2026-12-01T00:00:00.000Z" });
  assertEquals(/reference|reason|created_by/.test(op("special_advances").columns ?? ""), false);
  assertEquals(op("loyalty_cards_contracts").filters, { place_id: PLACE, owner_id: OWNER });
});

Deno.test("no owner reads none; a failed read is null, never an error and never an empty list", async () => {
  assertEquals(await ask(world(true, { place_members: { data: null } })), []);
  for (const table of ["place_members", "special_advances", "loyalty_cards_contracts"]) {
    assertEquals(await ask(world(true, { [table]: { error: { message: "down" } } })), null, table);
  }
});

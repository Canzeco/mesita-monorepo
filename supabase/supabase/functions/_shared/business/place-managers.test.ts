import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { revokeManagerByStaff, revokeMember } from "./place-managers.ts";

// The team's revoke writes are auth and data-loss paths: each must touch only
// the live row it means (MESITA-6168).

Deno.test("removing an editor touches only a live editor of that place", async () => {
  const f = fakeAdmin({ table: () => ({ data: { id: "m1" } }) });
  const res = await revokeMember(f.client, "m1", "p1", "owner", "2026-12-01T00:00:00Z");
  assertEquals(res.data, { id: "m1" });
  assertEquals(f.ops[0].kind, "update");
  assertEquals(f.ops[0].filters, { id: "m1", place_id: "p1", role: "editor", "revoked_at:is": null });
});

Deno.test("an editor promoted to owner meanwhile matches nothing: no row comes back", async () => {
  const f = fakeAdmin({ table: () => ({ data: null }) });
  assertEquals((await revokeMember(f.client, "m1", "p1", "owner", "2026-12-01T00:00:00Z")).data, null);
});

Deno.test("a staff revoke targets one live row and keeps the approval note unless a new one is given", async () => {
  const f = fakeAdmin({ table: () => ({ data: { place_id: "p1", consumer_id: "u1" } }) });
  await revokeManagerByStaff(f.client, "m1", "staff@mesita.test", null);
  assertEquals(f.ops[0].filters, { id: "m1", "revoked_at:is": null });
  assertEquals("note" in (f.ops[0].payload as object), false);
  await revokeManagerByStaff(f.client, "m1", "staff@mesita.test", "left the business");
  assertEquals((f.ops[1].payload as { note: string }).note, "left the business");
});

import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { revokeMember, setMemberRole } from "./place-managers.ts";

// The team's revoke writes are auth and data-loss paths: each must touch only
// the live row it means (MESITA-6168).

Deno.test("removing a member touches only a live editor or viewer of that place", async () => {
  const f = fakeAdmin({ table: () => ({ data: { id: "m1" } }) });
  const res = await revokeMember(f.client, "m1", "p1", "owner", "2026-12-01T00:00:00Z");
  assertEquals(res.data, { id: "m1" });
  assertEquals(f.ops[0].kind, "update");
  assertEquals(f.ops[0].filters, { id: "m1", place_id: "p1", "role:in": ["editor", "viewer"], "revoked_at:is": null });
});

Deno.test("a role change touches only a live editor or viewer of that place, never the owner (MESITA-6944)", async () => {
  const f = fakeAdmin({ table: () => ({ data: { id: "m1", role: "viewer" } }) });
  await setMemberRole(f.client, "m1", "p1", "viewer", "2026-12-14T00:00:00Z");
  assertEquals(f.ops[0].kind, "update");
  assertEquals(f.ops[0].filters, { id: "m1", place_id: "p1", "role:in": ["editor", "viewer"], "revoked_at:is": null });
});

Deno.test("an editor promoted to owner meanwhile matches nothing: no row comes back", async () => {
  const f = fakeAdmin({ table: () => ({ data: null }) });
  assertEquals((await revokeMember(f.client, "m1", "p1", "owner", "2026-12-01T00:00:00Z")).data, null);
});

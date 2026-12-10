import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { closeArchivedPlace } from "./place-archive.ts";

// Archiving a place is an auth path (MESITA-6184, MESITA-6604): a deleted
// place keeps no owner, no editor and no open invite that could seat one.

const staff = { id: "u1", email: "staff@example.com", emailLower: "staff@example.com", phone: null } as unknown as AuthedUser;

Deno.test("archiving revokes the place's open invites, and only its open ones", async () => {
  const f = fakeAdmin({ table: (op) => ({ data: op.table === "place_settings" ? [{ place_id: "p1" }] : null }) });
  assertEquals(await closeArchivedPlace(f.client, staff, "p1"), null);
  const invites = f.ops.filter((op) => op.table === "place_invites");
  assertEquals(invites.length, 1);
  assertEquals(invites[0].kind, "update");
  assertEquals(invites[0].filters, { place_id: "p1", "accepted_at:is": null, "revoked_at:is": null });
  assertEquals(Object.keys(invites[0].payload as Record<string, unknown>), ["revoked_at"]);
});

Deno.test("an invite revoke that fails answers 500, so the delete is retried", async () => {
  const f = fakeAdmin({
    table: (op) =>
      op.table === "place_invites"
        ? { error: { message: "boom" } }
        : { data: op.table === "place_settings" ? [{ place_id: "p1" }] : null },
  });
  const res = await closeArchivedPlace(f.client, staff, "p1");
  assertEquals(res?.status, 500);
});

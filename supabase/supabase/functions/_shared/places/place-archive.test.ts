import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { archivePlace } from "./place-archive.ts";

// Archiving a place is an auth path (MESITA-6184, MESITA-6604, MESITA-6617):
// a deleted place keeps no owner, no editor and no open invite. The team and
// invite revokes happen inside `place_archive`, under the place lock, never
// as separate writes from the EF.

const staff = { id: "u1", email: "staff@example.com", emailLower: "staff@example.com", phone: null } as unknown as AuthedUser;

const teamWrites = (ops: Array<{ table: string; kind: string }>) =>
  ops.filter((op) => ["places", "place_members", "place_invites"].includes(op.table) && op.kind !== "select");

Deno.test("archiving goes through place_archive and writes no team row itself", async () => {
  const f = fakeAdmin({
    rpc: () => ({ data: { ok: true, from: "active", archived_now: true } }),
    table: (op) => op.table === "place_settings" ? { error: { message: "boom" } } : { data: null },
  });
  const res = await archivePlace(f.client, staff, "p1");
  assertEquals(f.rpcs, [{ name: "place_archive", args: { p_place_id: "p1" } }]);
  assertEquals(teamWrites(f.ops), []);
  // The offers switch that failed answers 500, so the delete is retried.
  assertEquals(res.status, 500);
});

Deno.test("a failed place_archive answers 500 and writes nothing else", async () => {
  const f = fakeAdmin({ rpc: () => ({ error: { message: "boom" } }) });
  const res = await archivePlace(f.client, staff, "p1");
  assertEquals(res.status, 500);
  assertEquals(f.ops.length, 0);
});

Deno.test("an unknown place answers 404", async () => {
  const f = fakeAdmin({ rpc: () => ({ data: { ok: false, code: "not_found" } }) });
  const res = await archivePlace(f.client, staff, "p1");
  assertEquals(res.status, 404);
  assertEquals(f.ops.length, 0);
});

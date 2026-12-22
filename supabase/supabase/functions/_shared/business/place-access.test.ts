import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { canManage, placeAccess, requirePlaceAccess } from "./place-access.ts";

// Auth gate (MESITA-5466): the super-admin read and the manager row now start
// together. Staff must still win over a failing manager read, an owner's
// failing read must still be an error (500), and a stranger still gets null
// (404), never a role.

type Res = { data: unknown; error: { message: string } | null };

function fake(tables: { super_admins: Res; place_members: Res }) {
  return fakeAdmin({ table: (op) => tables[op.table as keyof typeof tables] });
}
const admin = (tables: { super_admins: Res; place_members: Res }) => fake(tables).client;

const user = { id: "u1", email: "a@b.c", emailLower: "a@b.c", phone: null, raw: { app_metadata: { providers: ["google"] } } } as unknown as AuthedUser;
const staff: Res = { data: { email: "a@b.c", user_id: "u1" }, error: null };
const notStaff: Res = { data: null, error: null };
const broken: Res = { data: null, error: { message: "boom" } };
const row = (role: "owner" | "editor") => ({
  data: { id: "m1", place_id: "p1", consumer_id: "u1", method: "invite", role, verified_at: "2026-01-01", expires_at: "infinity", revoked_at: null },
  error: null,
});

Deno.test("staff wins even when the manager read fails, and gets no manager row", async () => {
  assertEquals(await placeAccess(admin({ super_admins: staff, place_members: broken }), user, "p1"), { role: "superadmin", manager: null, seat: null });
  // Their own seat is told apart (MESITA-7696): staff who own the place get Settings › Place.
  assertEquals(await placeAccess(admin({ super_admins: staff, place_members: row("owner") }), user, "p1"), { role: "superadmin", manager: null, seat: "owner" });
});

Deno.test("a failing manager read for someone who is not staff is an error, not a 404", async () => {
  await assertRejects(() => placeAccess(admin({ super_admins: notStaff, place_members: broken }), user, "p1"));
  // checkSuperAdmin swallows its own error as "not staff": still the manager error.
  await assertRejects(() => placeAccess(admin({ super_admins: broken, place_members: broken }), user, "p1"));
});

Deno.test("no manager row is null; owner and editor map to their roles", async () => {
  assertEquals(await placeAccess(admin({ super_admins: notStaff, place_members: { data: null, error: null } }), user, "p1"), null);
  assertEquals((await placeAccess(admin({ super_admins: notStaff, place_members: row("owner") }), user, "p1"))?.role, "owner");
  assertEquals((await placeAccess(admin({ super_admins: notStaff, place_members: row("editor") }), user, "p1"))?.role, "editor");
});

Deno.test("the membership query reads this caller's live row for this place only", async () => {
  const f = fake({ super_admins: notStaff, place_members: row("owner") });
  await placeAccess(f.client, user, "p1");
  const op = f.ops.find((o) => o.table === "place_members");
  assertEquals(op?.filters, { place_id: "p1", consumer_id: "u1", "revoked_at:is": null });
});

Deno.test("only the owner and Mesita staff manage the team", () => {
  assertEquals(canManage("editor"), false);
  assertEquals(canManage("owner"), true);
  assertEquals(canManage("superadmin"), true);
});

Deno.test("requirePlaceAccess: a stranger gets a 404, a failed read a 500, a member their access", async () => {
  const stranger = await requirePlaceAccess(admin({ super_admins: notStaff, place_members: { data: null, error: null } }), user, "p1");
  assertEquals(stranger instanceof Response && stranger.status, 404);
  const failed = await requirePlaceAccess(admin({ super_admins: notStaff, place_members: broken }), user, "p1");
  assertEquals(failed instanceof Response && failed.status, 500);
  const member = await requirePlaceAccess(admin({ super_admins: notStaff, place_members: row("editor") }), user, "p1");
  assertEquals(member instanceof Response, false);
});

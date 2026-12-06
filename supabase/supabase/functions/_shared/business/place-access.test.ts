import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { placeAccess } from "./place-access.ts";

// Auth gate (MESITA-5466): the super-admin read and the manager row now start
// together. Staff must still win over a failing manager read, an owner's
// failing read must still be an error (500), and a stranger still gets null
// (404), never a role.

type Res = { data: unknown; error: { message: string } | null };

function admin(tables: { super_admins: Res; place_members: Res }): SupabaseClient {
  return {
    from(table: keyof typeof tables) {
      const res = tables[table];
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        update: () => q,
        maybeSingle: () => Promise.resolve(res),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const user = { id: "u1", email: "a@b.c", emailLower: "a@b.c", phone: null, raw: { app_metadata: { providers: ["google"] } } } as unknown as AuthedUser;
const staff: Res = { data: { email: "a@b.c", user_id: "u1" }, error: null };
const notStaff: Res = { data: null, error: null };
const broken: Res = { data: null, error: { message: "boom" } };
const row = (role: "owner" | "editor") => ({
  data: { id: "m1", place_id: "p1", consumer_id: "u1", method: "invite", role, verified_at: "2026-01-01", expires_at: "infinity", revoked_at: null },
  error: null,
});

Deno.test("staff wins even when the manager read fails, and gets no manager row", async () => {
  assertEquals(await placeAccess(admin({ super_admins: staff, place_members: broken }), user, "p1"), { role: "superadmin", manager: null });
  assertEquals(await placeAccess(admin({ super_admins: staff, place_members: row("owner") }), user, "p1"), { role: "superadmin", manager: null });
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

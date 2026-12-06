// The super-admin guard is what stands between an admin-* EF and the
// operator data it serves. These pin requireSuperAdmin's three answers
// — 401 with no identity on the session, 403 for a caller not in
// super_admins, ok for one who is — and the lookup itself: by email only,
// and none at all for a phone-only session (MESITA-2144). An operator is
// the Google account bound to the row: a non-Google session or another
// auth user holding the email is refused (MESITA-5967).
//
// The client is faked (no network, no DB) and records every lookup, so the
// order is asserted against the queries, not inferred from the answer.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "./auth.ts";
import { checkSuperAdmin, requireSuperAdmin } from "./auth-super-admin.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";

function user(overrides: Partial<AuthedUser> = {}): AuthedUser {
  return {
    id: USER_ID,
    email: "ops@example.com",
    emailLower: "ops@example.com",
    phone: null,
    raw: { app_metadata: { provider: "google", providers: ["google"] } },
    ...overrides,
  } as unknown as AuthedUser;
}

/** super_admins stub: answers a row when the email filter matches `match`,
 *  bound to `match.userId` (default the caller; null = not yet bound).
 *  Records each lookup's filter, select list and user_id write. */
function fakeAdmin(match: { email?: string; userId?: string | null; bindError?: boolean } = {}) {
  const lookups: [string, unknown][] = [];
  const selects: string[] = [];
  const binds: unknown[] = [];
  const admin = {
    from(table: string) {
      assertEquals(table, "super_admins");
      let filter: [string, unknown] | null = null;
      const chain = {
        select: (columns: string) => {
          selects.push(columns);
          return chain;
        },
        update: (row: { user_id: unknown }) => {
          binds.push(row.user_id);
          return chain;
        },
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({ error: match.bindError ? { message: "boom" } : null }).then(ok),
        is: () => chain,
        eq: (column: string, value: unknown) => {
          filter = [column, value];
          return chain;
        },
        maybeSingle: () => {
          if (filter) lookups.push(filter);
          const hit = filter !== null && filter[0] === "email" && filter[1] === match.email;
          return Promise.resolve({
            data: hit ? { email: match.email, user_id: match.userId === undefined ? USER_ID : match.userId } : null,
            error: null,
          });
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, lookups, selects, binds };
}

Deno.test("requireSuperAdmin: no email and no phone on the session is a 401, with no lookup", async () => {
  const { admin, lookups } = fakeAdmin();
  const res = await requireSuperAdmin(admin, user({ email: null, emailLower: null, phone: null }));
  assert(!res.ok);
  assertEquals(res.response.status, 401);
  assertEquals(lookups, []);
});

Deno.test("requireSuperAdmin: a caller not in super_admins is a 403 with the caller's message", async () => {
  const res = await requireSuperAdmin(fakeAdmin().admin, user(), "Only admins can create places.");
  assert(!res.ok);
  assertEquals(res.response.status, 403);
  assertEquals((await res.response.json()).error, "Only admins can create places.");
});

Deno.test("requireSuperAdmin: a listed email passes", async () => {
  const res = await requireSuperAdmin(fakeAdmin({ email: "ops@example.com" }).admin, user());
  assert(res.ok);
});

Deno.test("requireSuperAdmin: a phone-only session is a 403, not a 401, with no lookup", async () => {
  const { admin, lookups } = fakeAdmin({ email: "ops@example.com" });
  const res = await requireSuperAdmin(admin, user({ email: null, emailLower: null, phone: "+525500000000" }));
  assert(!res.ok);
  assertEquals(res.response.status, 403);
  assertEquals(lookups, []);
});

Deno.test("checkSuperAdmin: one lookup, by email, selecting only email and user_id", async () => {
  const listed = fakeAdmin({ email: "ops@example.com" });
  assertEquals(await checkSuperAdmin(listed.admin, user({ phone: "+525500000000" })), true);
  assertEquals(listed.lookups, [["email", "ops@example.com"]]);
  assertEquals(listed.selects, ["email, user_id"]);

  // An email miss is the answer — the session's phone is never tried.
  const missed = fakeAdmin({ email: "someone-else@example.com" });
  assertEquals(await checkSuperAdmin(missed.admin, user({ phone: "+525500000000" })), false);
  assertEquals(missed.lookups, [["email", "ops@example.com"]]);
});

Deno.test("requireSuperAdmin: a listed email on a session without Google is a 403, with no lookup", async () => {
  for (const app_metadata of [{ provider: "email", providers: ["email"] }, {}]) {
    const { admin, lookups } = fakeAdmin({ email: "ops@example.com" });
    const res = await requireSuperAdmin(admin, user({ raw: { app_metadata } } as Partial<AuthedUser>));
    assert(!res.ok);
    assertEquals(res.response.status, 403);
    assertEquals(lookups, []);
  }
});

Deno.test("requireSuperAdmin: a bound operator account that also holds a password or phone identity is a 403, with no lookup", async () => {
  // A password sign-up auto-linked to Google later carries providers
  // ["email","google"]: its password session reaches the same user.id.
  for (
    const app_metadata of [
      { provider: "email", providers: ["email", "google"] },
      { provider: "google", providers: ["google", "email"] },
      { provider: "phone", providers: ["phone", "google"] },
    ]
  ) {
    const { admin, lookups } = fakeAdmin({ email: "ops@example.com" });
    const res = await requireSuperAdmin(admin, user({ raw: { app_metadata } } as Partial<AuthedUser>));
    assert(!res.ok);
    assertEquals(res.response.status, 403);
    assertEquals(lookups, []);
  }
});

Deno.test("requireSuperAdmin: a listed email bound to another auth user is a 403", async () => {
  const { admin, binds } = fakeAdmin({ email: "ops@example.com", userId: "00000000-0000-4000-8000-000000000002" });
  const res = await requireSuperAdmin(admin, user());
  assert(!res.ok);
  assertEquals(res.response.status, 403);
  assertEquals(binds, []);
});

Deno.test("checkSuperAdmin: an unbound row binds to the first Google caller; a failed bind refuses", async () => {
  const fresh = fakeAdmin({ email: "ops@example.com", userId: null });
  assertEquals(await checkSuperAdmin(fresh.admin, user()), true);
  assertEquals(fresh.binds, [USER_ID]);

  const broken = fakeAdmin({ email: "ops@example.com", userId: null, bindError: true });
  assertEquals(await checkSuperAdmin(broken.admin, user()), false);
});

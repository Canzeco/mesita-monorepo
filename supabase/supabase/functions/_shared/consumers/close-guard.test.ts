import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { closeGuard, type CloseGuardDeps, isSuperAdmin, managesPlace } from "./close-guard.ts";

// A shared Google account must never lose Business or Admin because its
// owner closed the guest account (MESITA-3777). The refusal is a 409 with a
// plain message; anything else may close.

const yes = () => Promise.resolve({ ok: true as const, value: true });
const no = () => Promise.resolve({ ok: true as const, value: false });
const boom = () => Promise.resolve({ ok: false as const, error: "down" });

function d(managesPlace: CloseGuardDeps["managesPlace"], isSuperAdmin: CloseGuardDeps["isSuperAdmin"]): CloseGuardDeps {
  return { managesPlace, isSuperAdmin };
}

Deno.test("a guest who runs no place and is not an admin may close", async () => {
  assertEquals(await closeGuard(d(no, no)), { ok: true });
});

Deno.test("a place owner is refused with runs_a_place", async () => {
  const res = await closeGuard(d(yes, no));
  assertEquals(res.ok, false);
  if (!res.ok) {
    assertEquals(res.status, 409);
    assertEquals(res.body.code, "runs_a_place");
  }
});

Deno.test("a super-admin is refused with is_admin", async () => {
  const res = await closeGuard(d(no, yes));
  if (res.ok) throw new Error("expected a refusal");
  assertEquals(res.body.code, "is_admin");
});

Deno.test("a failed read refuses (500) rather than closing blind", async () => {
  const a = await closeGuard(d(boom, no));
  const b = await closeGuard(d(no, boom));
  assertEquals([a.ok, b.ok], [false, false]);
  if (!a.ok && !b.ok) assertEquals([a.status, b.status], [500, 500]);
});

// A fake admin that records each filter chain and answers per table + column.
type Call = { table: string; filters: Array<[string, string, unknown]> };
function fakeAdmin(answer: (c: Call) => { count?: number; error?: { message: string } }) {
  const calls: Call[] = [];
  const admin = {
    from(table: string) {
      const call: Call = { table, filters: [] };
      calls.push(call);
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => (call.filters.push(["eq", col, v]), q),
        is: (col: string, v: unknown) => (call.filters.push(["is", col, v]), q),
        then: (resolve: (v: unknown) => unknown) => resolve({ count: null, error: null, ...answer(call) }),
      };
      return q;
    },
  };
  return { admin: admin as unknown as SupabaseClient, calls };
}

Deno.test("managesPlace counts only live memberships of this consumer", async () => {
  const { admin, calls } = fakeAdmin(() => ({ count: 1 }));
  assertEquals(await managesPlace(admin, "u1"), { ok: true, value: true });
  assertEquals(calls[0].table, "place_members");
  assertEquals(calls[0].filters, [["eq", "consumer_id", "u1"], ["is", "revoked_at", null]]);
  assertEquals(await managesPlace(fakeAdmin(() => ({ count: 0 })).admin, "u1"), { ok: true, value: false });
  assertEquals(await managesPlace(fakeAdmin(() => ({ error: { message: "x" } })).admin, "u1"), { ok: false, error: "x" });
});

Deno.test("isSuperAdmin: the email fallback runs only when user_id matched nothing", async () => {
  const hit = fakeAdmin(() => ({ count: 1 }));
  assertEquals(await isSuperAdmin(hit.admin, "u1", "a@b.co"), { ok: true, value: true });
  assertEquals(hit.calls.length, 1);
  assertEquals(hit.calls[0].filters, [["eq", "user_id", "u1"]]);

  const byEmail = fakeAdmin((c) => ({ count: c.filters[0][1] === "email" ? 1 : 0 }));
  assertEquals(await isSuperAdmin(byEmail.admin, "u1", "a@b.co"), { ok: true, value: true });
  assertEquals(byEmail.calls.map((c) => c.filters), [[["eq", "user_id", "u1"]], [["eq", "email", "a@b.co"]]]);

  const noEmail = fakeAdmin(() => ({ count: 0 }));
  assertEquals(await isSuperAdmin(noEmail.admin, "u1", null), { ok: true, value: false });
  assertEquals(noEmail.calls.length, 1);

  const failed = fakeAdmin(() => ({ error: { message: "down" } }));
  assertEquals(await isSuperAdmin(failed.admin, "u1", "a@b.co"), { ok: false, error: "down" });
  assertEquals(failed.calls.length, 1);
});

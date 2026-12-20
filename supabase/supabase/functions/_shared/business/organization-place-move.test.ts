// MESITA-7469: a place is offered to an email, and only the person signed in
// with that email answers. The email an answer carries is never the body's.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { moveOrganizationPlace } from "./organization-place-move.ts";

const PLACE = "00000000-0000-4000-8000-000000007469";

function world(answer: Record<string, unknown>) {
  const calls: Record<string, unknown>[] = [];
  // Every table read or write (the ledger row) answers empty.
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => key === "then" ? (ok: (v: unknown) => unknown) => ok({ data: null, error: null }) : () => chain,
  });
  const admin = {
    rpc: (_name: string, args: Record<string, unknown>) => {
      calls.push(args);
      return Promise.resolve({ data: answer, error: null });
    },
    from: () => chain,
  } as unknown as SupabaseClient;
  return { admin, calls };
}
const user = (emailLower: string | null) => ({ id: "00000000-0000-4000-8000-00000000aaaa", email: emailLower, emailLower, phone: null }) as unknown as AuthedUser;

Deno.test("an answer is checked against the session's email, never the body's", async () => {
  const w = world({ ok: true, code: "ok" });
  const res = await moveOrganizationPlace({ admin: w.admin, user: user("thief@example.com") }, { place_id: PLACE, action: "decline", email: "heir@example.com" });
  assertEquals(res.status, 200);
  assertEquals(w.calls[0].p_email, "thief@example.com");
});

Deno.test("a session with no email answers no offer", async () => {
  const w = world({ ok: true, code: "ok" });
  const res = await moveOrganizationPlace({ admin: w.admin, user: user(null) }, { place_id: PLACE, action: "accept", email: "heir@example.com" });
  assertEquals(res.status, 409);
  assertEquals(w.calls.length, 0);
});

Deno.test("a refusal from the database is passed on with its code", async () => {
  const w = world({ ok: false, code: "no_offer" });
  const res = await moveOrganizationPlace({ admin: w.admin, user: user("a@example.com") }, { place_id: PLACE, action: "decline" });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "no_offer");
});

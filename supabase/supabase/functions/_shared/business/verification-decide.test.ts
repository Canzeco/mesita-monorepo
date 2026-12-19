// MESITA-6170: a staff decision grants or removes place ownership, so it is
// tested at its door: what is asked of place_verification_decide and what the
// reviewer is told back.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { decideVerification } from "./verification-decide.ts";

const REQUEST = "11111111-1111-4111-8111-111111111111";
const MANAGER = "22222222-2222-4222-8222-222222222222";
const SUCCESSOR = "33333333-3333-4333-8333-333333333333";
const USER = { id: "44444444-4444-4444-8444-444444444444", emailLower: "ops@example.com" };

type Call = { fn: string; args: Record<string, unknown> };

function fakeAdmin(answer: { data?: unknown; error?: { message: string } }) {
  const calls: Call[] = [];
  const admin = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test("approve asks for the request's decision and tells the reviewer the resulting role", async () => {
  const { admin, calls } = fakeAdmin({ data: { ok: true, code: "ok", role: "editor" } });
  const res = await decideVerification(admin, USER, {
    decision: "approve", requestId: REQUEST, managerId: MANAGER, note: "called them",
  });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, role: "editor" });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].fn, "place_verification_decide");
  assertEquals(calls[0].args.p_decision, "approve");
  assertEquals(calls[0].args.p_request_id, REQUEST);
  assertEquals(calls[0].args.p_manager_id, null);
  assertEquals(calls[0].args.p_reviewer, "ops@example.com");
  assertEquals(calls[0].args.p_note, "called them");
  assertEquals(calls[0].args.p_actor, USER.id);
});

Deno.test("approving a claim on a place with an owner asks them and names no role (MESITA-7447)", async () => {
  const { admin } = fakeAdmin({ data: { ok: true, code: "ok", role: null, ask: "declined" } });
  const res = await decideVerification(admin, USER, { decision: "approve", requestId: REQUEST, managerId: MANAGER, note: null });
  assertEquals(await res.json(), { ok: true, role: null, ask: "declined" });
});

Deno.test("a request already decided answers 409 not_pending", async () => {
  const { admin } = fakeAdmin({ data: { ok: false, code: "not_pending" } });
  for (const decision of ["approve", "reject"] as const) {
    const res = await decideVerification(admin, USER, { decision, requestId: REQUEST, managerId: MANAGER, note: null });
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "not_pending");
  }
});

Deno.test("revoke with no live row answers 404", async () => {
  const { admin, calls } = fakeAdmin({ data: { ok: false, code: "not_found" } });
  const res = await decideVerification(admin, USER, { decision: "revoke", requestId: REQUEST, managerId: MANAGER, note: null });
  assertEquals(res.status, 404);
  assertEquals(calls[0].args.p_manager_id, MANAGER);
  assertEquals(calls[0].args.p_request_id, null);
});

Deno.test("revoke passes the named successor and says who now owns the place", async () => {
  const { admin, calls } = fakeAdmin({ data: { ok: true, code: "ok", successor_id: SUCCESSOR, invites_revoked: 2 } });
  const res = await decideVerification(admin, USER, {
    decision: "revoke", requestId: REQUEST, managerId: MANAGER, successorId: SUCCESSOR, note: "left the business",
  });
  assertEquals(await res.json(), { ok: true, successor_id: SUCCESSOR });
  assertEquals(calls[0].args.p_successor_id, SUCCESSOR);
});

Deno.test("a successor who is not a live editor is a 400, and a database error a 500", async () => {
  const bad = fakeAdmin({ data: { ok: false, code: "bad_successor" } });
  const refused = await decideVerification(bad.admin, USER, {
    decision: "revoke", requestId: REQUEST, managerId: MANAGER, successorId: SUCCESSOR, note: null,
  });
  assertEquals(refused.status, 400);
  const broken = fakeAdmin({ error: { message: "audit insert failed" } });
  const res = await decideVerification(broken.admin, USER, { decision: "reject", requestId: REQUEST, managerId: MANAGER, note: null });
  assertEquals(res.status, 500);
});

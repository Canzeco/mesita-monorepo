// MESITA-7125 — the guarantor's link and signature, against a fake database:
// the key never reaches it (only its hash does), the evidence comes from the
// request and never from the body, and every refusal keeps its code. The rule
// itself is the database's (commerce_guarantors.test.sql).
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { createGuarantorLink, GUARANTOR_LINK, isGuarantorKey, readGuarantorLink, signAsGuarantor } from "./guarantor.ts";
import { sha256Hex } from "./payments-terms.ts";

const PLACE = "00000000-0000-4000-8000-000000007125";
const user = { id: "owner-1", email: "o@example.com" } as AuthedUser;

function fake(answer: unknown) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => (calls.push({ name, args }), Promise.resolve({ data: answer, error: null })),
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test("the owner's link: a fresh key in the URL, only its hash in the database", async () => {
  const a = fake({ ok: true, guarantor: { required: true, state: "invited", blocks_sales: true } });
  const res = await createGuarantorLink(a.admin, { placeId: PLACE, user, name: "Ana" });
  const body = await res.json();
  const key = String(body.url).slice(GUARANTOR_LINK.length);
  assertEquals(isGuarantorKey(key), true);
  assertEquals(a.calls[0].args.p_token_hash, await sha256Hex(key));
  assertEquals(JSON.stringify(a.calls).includes(key), false);
  assertEquals([body.guarantor.state, body.guarantor.blocks_sales], ["invited", true]);
  assertEquals(res.headers.get("Cache-Control"), "no-store");
});

Deno.test("refusals keep their code and status", async () => {
  for (const [code, status] of [["not_owner", 403], ["not_required", 409], ["needs_contract", 409], ["already_signed", 409], ["commerce_account_terminated", 409]] as const) {
    const res = await createGuarantorLink(fake({ ok: false, code }).admin, { placeId: PLACE, user, name: null });
    assertEquals([res.status, (await res.json()).code], [status, code]);
  }
  const gone = await readGuarantorLink(fake(null).admin, "k");
  assertEquals([gone.status, (await gone.json()).code], [404, "gone"]);
});

Deno.test("the signature: the platform's IP, the signed-in person, the version they were shown", async () => {
  const s = fake({ ok: true, replay: false, signed_at: "2026-12-16T00:00:00Z" });
  const res = await signAsGuarantor(s.admin, {
    key: "k", userId: "guest-1", legalName: "Gabriel Garante", email: null, termsVersion: "v1",
    headers: new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9", "user-agent": "probe" }),
  });
  assertEquals(res.status, 200);
  assertMatch(String(s.calls[0].args.p_token_hash), /^[0-9a-f]{64}$/);
  assertEquals(
    [s.calls[0].args.p_consumer_id, s.calls[0].args.p_ip, s.calls[0].args.p_user_agent, s.calls[0].args.p_terms_version],
    ["guest-1", "203.0.113.9", "probe", "v1"],
  );
});

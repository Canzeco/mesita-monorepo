// MESITA-6621 — the owner's email on a credit-line decision. Pinned because a
// wrong recipient leaks a place's credit decision to someone else, and a send
// that throws would turn a landed decision into a 500 the admin retries.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { notifyCreditLineDecision } from "./credit-line-notify.ts";
import { RESEND_URL } from "../integrations/email/email.ts";

const LINE = "11111111-1111-4111-8111-111111111111";
const PLACE = "22222222-2222-4222-8222-222222222222";

function row(over: Record<string, unknown> = {}) {
  return {
    id: LINE,
    place_id: PLACE,
    status: "approved",
    currency: "MXN",
    local_cents: 1_800_000,
    usd_cents: 100_000,
    signed_by_email: "owner@example.com",
    decision_note: null,
    places: { name: "Taquería Uno" },
    ...over,
  };
}

function adminWith(data: unknown, error: { message: string } | null = null): SupabaseClient {
  const q = {
    select: () => q,
    eq: (_c: string, v: string) => {
      assertEquals(v, LINE);
      return q;
    },
    maybeSingle: () => Promise.resolve({ data, error }),
  };
  return { from: (t: string) => (assertEquals(t, "place_credit_lines"), q) } as unknown as SupabaseClient;
}

const KEYS = (k: string) => ({ EMAIL_API_KEY: "re_test", EMAIL_FROM: "Mesita <hola@mesita.ai>" } as Record<string, string>)[k];

function capture(respond: () => Promise<Response> = () => Promise.resolve(Response.json({ id: "em_1" }))) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

Deno.test("no EMAIL_API_KEY / EMAIL_FROM: nothing is sent, a skip is answered", async () => {
  for (const env of [() => undefined, (k: string) => (k === "EMAIL_API_KEY" ? "re_test" : undefined)]) {
    const { calls, fetchFn } = capture();
    const res = await notifyCreditLineDecision(adminWith(row()), LINE, { env, fetchFn });
    assertEquals(res, { status: "skipped", reason: "no_key" });
    assertEquals(calls.length, 0);
  }
});

Deno.test("approved: one email to the signer, in Spanish for a peso place, with the size and the link", async () => {
  const { calls, fetchFn } = capture();
  const res = await notifyCreditLineDecision(adminWith(row()), LINE, { env: KEYS, fetchFn });
  assertEquals(res, { status: "sent", id: "em_1" });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, RESEND_URL);
  const h = calls[0].init.headers as Record<string, string>;
  assertEquals(h.Authorization, "Bearer re_test");
  assertEquals(h["Idempotency-Key"], `credit-line-decision/${LINE}`);
  const body = JSON.parse(String(calls[0].init.body));
  assertEquals(body.to, ["owner@example.com"]);
  assertEquals(body.from, "Mesita <hola@mesita.ai>");
  assertEquals(body.subject, "Mesita aprobó tu línea de crédito");
  // MESITA-6751: the US$ size, today's amount as an estimate, and the step left: accept it.
  assertStringIncludes(body.text, "línea de crédito de US$1,000");
  assertStringIncludes(body.text, "(unos MX$18,000 hoy)");
  assertStringIncludes(body.text, "acéptala en Commerce");
  assertStringIncludes(body.text, "Taquería Uno");
  assertStringIncludes(body.text, `https://business.mesita.ai/places/${PLACE}/payments`);
});

Deno.test("rejected: the reason Mesita wrote, in English for a dollar place", async () => {
  const { calls, fetchFn } = capture();
  const r = row({ status: "rejected", currency: "USD", local_cents: 100_000, decision_note: "Too new to judge.", signed_by_email: "boss@example.com" });
  await notifyCreditLineDecision(adminWith(r), LINE, { env: KEYS, fetchFn });
  const body = JSON.parse(String(calls[0].init.body));
  assertEquals(body.to, ["boss@example.com"]);
  assertEquals(body.subject, "Mesita didn't approve your credit line request");
  assertStringIncludes(body.text, "Mesita's reason: Too new to judge.");
  assertStringIncludes(body.text, "US$1,000 for");
});

Deno.test("a failed or thrown send never throws: the decision's answer stands", async () => {
  const refused = capture(() => Promise.resolve(Response.json({ message: "invalid key" }, { status: 401 })));
  assertEquals(await notifyCreditLineDecision(adminWith(row()), LINE, { env: KEYS, fetchFn: refused.fetchFn }), {
    status: "failed",
    error: "http 401: invalid key",
  });
  const down = capture(() => Promise.reject(new Error("network down")));
  const res = await notifyCreditLineDecision(adminWith(row()), LINE, { env: KEYS, fetchFn: down.fetchFn });
  assertEquals(res, { status: "failed", error: "network down" });
  const broken = { from: () => { throw new Error("db gone"); } } as unknown as SupabaseClient;
  assertEquals((await notifyCreditLineDecision(broken, LINE, { env: KEYS, fetchFn: down.fetchFn })).status, "failed");
});

Deno.test("no email for a line that is not approved or rejected, or with no signer address", async () => {
  const { calls, fetchFn } = capture();
  assertEquals(await notifyCreditLineDecision(adminWith(row({ status: "pending" })), LINE, { env: KEYS, fetchFn }), {
    status: "skipped",
    reason: "not_decided",
  });
  const none = await notifyCreditLineDecision(adminWith(row({ signed_by_email: null })), LINE, { env: KEYS, fetchFn });
  assertEquals(none, { status: "skipped", reason: "no_recipient" });
  const gone = await notifyCreditLineDecision(adminWith(null), LINE, { env: KEYS, fetchFn });
  assert(gone.status === "skipped");
  assertEquals(calls.length, 0);
});

// MESITA-7469, MESITA-7477: a place is offered to an email, and only the
// person signed in with that email answers. The email an answer carries is
// never the body's. Once the database has written a move the door answers ok,
// whatever happens to the ledger row or the emails.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { MOVE_REFUSED, moveOrganizationPlace } from "./organization-place-move.ts";

const PLACE = "00000000-0000-4000-8000-000000007469";
const ME = "00000000-0000-4000-8000-00000000aaaa";
const OLD_OWNER = "00000000-0000-4000-8000-00000000bbbb";
const EDITOR = "00000000-0000-4000-8000-00000000cccc";
const VIEWER = "00000000-0000-4000-8000-00000000dddd";

/** A database that answers the move with `answer`, an auth that knows every
 *  person's email, and an email provider that counts what it is asked to send.
 *  `ledger: "throws"` breaks the admin_operator_events write. */
function world(answer: Record<string, unknown>, opts: { ledger?: "throws"; provider?: "down" } = {}) {
  const calls: Record<string, unknown>[] = [];
  const sent: { to: string; subject: string }[] = [];
  const table = (name: string): unknown => {
    if (name === "admin_operator_events" && opts.ledger === "throws") throw new Error("ledger is down");
    const chain: unknown = new Proxy(() => {}, {
      get: (_t, key) => {
        if (key === "maybeSingle") return () => Promise.resolve({ data: name === "consumers" ? { id: ME, phone: null, deleted_at: null } : null, error: null });
        if (key === "then") return (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
        return () => chain;
      },
    });
    return chain;
  };
  const admin = {
    rpc: (_name: string, args: Record<string, unknown>) => {
      calls.push(args);
      return Promise.resolve({ data: answer, error: null });
    },
    from: table,
    auth: { admin: { getUserById: (id: string) => Promise.resolve({ data: { user: { email: `${id.slice(-4)}@example.com` } }, error: null }) } },
  } as unknown as SupabaseClient;
  const deps = {
    env: (k: string) => ({ EMAIL_API_KEY: "key", EMAIL_FROM: "Mesita <no-reply@example.com>" })[k],
    fetchFn: ((_url: string, init: { body: string }) => {
      if (opts.provider === "down") return Promise.reject(new Error("provider is down"));
      const body = JSON.parse(init.body) as { to: string[]; subject: string };
      sent.push({ to: body.to[0], subject: body.subject });
      return Promise.resolve(new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
    }) as unknown as typeof fetch,
  };
  return { admin, calls, sent, deps };
}
const user = (emailLower: string | null) => ({ id: ME, email: emailLower, emailLower, phone: null }) as unknown as AuthedUser;
const move = (w: ReturnType<typeof world>, body: Record<string, unknown>, email: string | null = "me@example.com") =>
  moveOrganizationPlace({ admin: w.admin, user: user(email) }, { place_id: PLACE, ...body }, w.deps);

Deno.test("an answer is checked against the session's email, never the body's", async () => {
  const w = world({ ok: true, code: "ok", from: OLD_OWNER });
  const res = await move(w, { action: "decline", email: "heir@example.com" }, "thief@example.com");
  assertEquals(res.status, 200);
  assertEquals(w.calls[0].p_email, "thief@example.com");
});

Deno.test("a session with no email answers no offer", async () => {
  const w = world({ ok: true, code: "ok" });
  const res = await move(w, { action: "accept", email: "heir@example.com" }, null);
  assertEquals(res.status, 409);
  assertEquals(w.calls.length, 0);
});

Deno.test("accept sends the amount the dialog showed, or none", async () => {
  const w = world({ ok: true, code: "ok", from: OLD_OWNER, ended: [] });
  await move(w, { action: "accept", owed_cents: 22000, currency: "MXN" });
  assertEquals([w.calls[0].p_owed_cents, w.calls[0].p_currency], [22000, "mxn"]);
  // An older page sends no amount: the accept goes through at what is true now.
  await move(w, { action: "accept" });
  assertEquals([w.calls[1].p_owed_cents, w.calls[1].p_currency], [null, null]);
  await move(w, { action: "accept", owed_cents: "22000", currency: "mxn" });
  assertEquals([w.calls[2].p_owed_cents, w.calls[2].p_currency], [null, null]);
});

Deno.test("every refusal of the database has its status and its own sentence", async () => {
  const expected: Record<string, number> = {
    not_found: 404, bad_email: 400, yourself: 400, closing: 409, no_offer: 409, expired: 409,
    too_soon: 409, too_many: 429, credit: 409, in_flight: 409, changed: 409,
  };
  assertEquals(Object.keys(MOVE_REFUSED).sort(), Object.keys(expected).sort());
  const sentences = new Set<string>();
  for (const [code, status] of Object.entries(expected)) {
    const w = world({ ok: false, code });
    const res = await move(w, { action: "accept" });
    const body = await res.json();
    assertEquals([code, res.status, body.code], [code, status, code]);
    sentences.add(body.error);
    assertEquals(w.sent.length, 0);
  }
  assertEquals(sentences.size, Object.keys(expected).length);
  assertEquals(MOVE_REFUSED.no_offer.error, "This offer was cancelled, has ended, or was sent to a different email. Check which Google account you are signed in with.");
});

Deno.test("a refusal carries the amount, the currency and the opening time the database gave", async () => {
  const changed = await (await move(world({ ok: false, code: "changed", owed_cents: 32000, currency: "mxn" }), { action: "accept", owed_cents: 22000, currency: "mxn" })).json();
  assertEquals([changed.owed_cents, changed.currency], [32000, "mxn"]);
  const soon = await (await move(world({ ok: false, code: "too_soon", opens_at: "2026-12-20T10:00:00+00:00" }), { action: "accept" })).json();
  assertEquals(soon.opens_at, "2026-12-20T10:00:00+00:00");
});

Deno.test("a move the database wrote answers ok when the ledger write throws", async () => {
  const w = world({ ok: true, code: "ok", from: OLD_OWNER, to: ME, owed_cents: 22000, currency: "mxn", ended: [EDITOR] }, { ledger: "throws" });
  const res = await move(w, { action: "accept", owed_cents: 22000, currency: "mxn" });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, already: false, owed_cents: 22000, currency: "mxn" });
  // The emails still go.
  assertEquals(w.sent.length, 2);
});

Deno.test("and when the email provider is down", async () => {
  const accepted = await move(world({ ok: true, code: "ok", from: OLD_OWNER, ended: [EDITOR] }, { provider: "down" }), { action: "accept" });
  assertEquals(accepted.status, 200);
  const offered = await move(world({ ok: true, code: "ok" }, { provider: "down" }), { action: "offer", email: "heir@example.com" });
  assertEquals(await offered.json(), { ok: true, email_sent: false });
});

Deno.test("a database error says the change could not be confirmed", async () => {
  const w = world({});
  (w.admin as unknown as { rpc: unknown }).rpc = () => Promise.resolve({ data: null, error: { message: "boom" } });
  const res = await move(w, { action: "accept" });
  assertEquals(res.status, 500);
  assertEquals((await res.json()).error, "We could not confirm this. Reload before trying again.");
});

Deno.test("each action sends its emails: offer 2, accept 1 and one per seat ended, decline 1, cancel 0", async () => {
  const offer = world({ ok: true, code: "ok" });
  assertEquals(await (await move(offer, { action: "offer", email: "Heir@Example.com" })).json(), { ok: true, email_sent: true });
  assertEquals(offer.sent.map((e) => e.to), ["heir@example.com", "me@example.com"]);

  const accept = world({ ok: true, code: "ok", from: OLD_OWNER, to: ME, owed_cents: null, currency: null, ended: [EDITOR, VIEWER] });
  await move(accept, { action: "accept" });
  assertEquals(accept.sent.map((e) => e.to).sort(), ["bbbb@example.com", "cccc@example.com", "dddd@example.com"]);
  assertEquals(accept.sent.find((e) => e.to === "bbbb@example.com")?.subject, "me@example.com accepted Mesita");

  const decline = world({ ok: true, code: "ok", from: OLD_OWNER });
  await move(decline, { action: "decline" });
  assertEquals(decline.sent.map((e) => e.to), ["bbbb@example.com"]);

  const cancel = world({ ok: true, code: "ok" });
  await move(cancel, { action: "cancel" });
  assertEquals(cancel.sent.length, 0);
});

Deno.test("a repeat accept answers ok, already, and sends nothing again", async () => {
  const w = world({ ok: true, code: "ok", already: true, from: OLD_OWNER, to: ME, owed_cents: 22000, currency: "mxn", ended: [] });
  const res = await move(w, { action: "accept" });
  assertEquals(await res.json(), { ok: true, already: true, owed_cents: 22000, currency: "mxn" });
  assertEquals(w.sent.length, 0);
});

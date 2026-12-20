// MESITA-7480: once the database has changed a place's owner the door answers
// ok, whatever happens to the ledger row or the emails, and a database error
// is never shown to the caller.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { transferPlaceOwner } from "./owner-transfer.ts";

const id = (x: string) => `00000000-0000-4000-8000-00000000${x}`;
const [PLACE, SEAT, OLD, NEW, EDITOR] = ["7480", "5ea7", "bbbb", "eeee", "cccc"].map(id);

function world(answer: { data?: unknown; error?: { message: string } }, broken = false) {
  const sent: { to: string; text: string }[] = [];
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => {
      if (key === "maybeSingle") return () => Promise.resolve({ data: null, error: null });
      if (key === "then") return (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
      return () => chain;
    },
  });
  const admin = {
    rpc: () => Promise.resolve({ data: null, error: null, ...answer }),
    from: (name: string) => {
      if (broken && name === "admin_operator_events") throw new Error("ledger is down");
      return chain;
    },
    auth: { admin: { getUserById: (u: string) => Promise.resolve({ data: { user: { email: `${u.slice(-4)}@example.com` } }, error: null }) } },
  } as unknown as SupabaseClient;
  const deps = {
    env: (k: string) => ({ EMAIL_API_KEY: "key", EMAIL_FROM: "Mesita <no-reply@example.com>" })[k],
    fetchFn: ((_url: string, init: { body: string }) => {
      if (broken) return Promise.reject(new Error("provider is down"));
      const body = JSON.parse(init.body) as { to: string[]; text: string };
      sent.push({ to: body.to[0], text: body.text });
      return Promise.resolve(new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
    }) as unknown as typeof fetch,
  };
  const user = { id: id("aaaa"), email: "staff@example.com", emailLower: "staff@example.com", phone: null } as unknown as AuthedUser;
  return { sent, go: () => transferPlaceOwner({ admin, user, role: "superadmin" }, { placeId: PLACE, managerId: SEAT }, deps) };
}
const DONE = { ok: true, code: "ok", from: OLD, to: NEW, owed_cents: 22000, currency: "mxn", ended: [EDITOR] };

Deno.test("the old owner and each person whose seat ended get an email, and it names the new owner", async () => {
  const w = world({ data: DONE });
  assertEquals(await (await w.go()).json(), { ok: true, already: false, owed_cents: 22000, currency: "mxn" });
  assertEquals(w.sent.map((e) => e.to).sort(), ["bbbb@example.com", "cccc@example.com"]);
  assertEquals(w.sent.find((e) => e.to === "bbbb@example.com")?.text.startsWith("Mesita made eeee@example.com the owner of"), true);
});

Deno.test("a transfer the database wrote answers ok when the ledger and the emails fail", async () => {
  const res = await world({ data: DONE }, true).go();
  assertEquals([res.status, (await res.json()).ok], [200, true]);
});

Deno.test("a repeat answers ok and emails nobody again", async () => {
  const w = world({ data: { ...DONE, already: true, ended: [] } });
  assertEquals((await (await w.go()).json()).already, true);
  assertEquals(w.sent.length, 0);
});

Deno.test("a database error is not shown to the caller", async () => {
  const res = await world({ error: { message: "secret table detail" } }).go();
  const body = await res.json();
  assertEquals([res.status, body.error], [500, "We could not confirm this. Reload before trying again."]);
});

Deno.test("a refusal keeps its code and sentence", async () => {
  const res = await world({ data: { ok: false, code: "in_flight" } }).go();
  const body = await res.json();
  assertEquals([res.status, body.code, body.error], [409, "in_flight", "A payment is in progress at this place. Try again in a few minutes."]);
});

// MESITA-7481: once the database has written a staff transfer the door answers
// ok whatever happens to the ledger row or the emails, and a database error
// never reaches the page in the database's own words.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { transferPlace } from "./place-transfer.ts";

const PLACE = "00000000-0000-4000-8000-000000007481";
const SEAT = "00000000-0000-4000-8000-000000000001";
const STAFF = "00000000-0000-4000-8000-00000000aaaa";
const OLD_OWNER = "00000000-0000-4000-8000-00000000bbbb";
const EDITOR = "00000000-0000-4000-8000-00000000cccc";

/** A database that answers the transfer with `answer`, and an email provider
 *  that counts what it is asked to send. `broken`: the ledger and the provider
 *  both fail. */
function world(answer: { data: unknown; error: { message: string } | null }, broken = false) {
  const sent: { to: string; subject: string }[] = [];
  const calls: Record<string, unknown>[] = [];
  const table = (name: string): unknown => {
    if (name === "admin_operator_events" && broken) throw new Error("ledger is down");
    const chain: unknown = new Proxy(() => {}, {
      get: (_t, key) => {
        if (key === "maybeSingle") return () => Promise.resolve({ data: null, error: null });
        if (key === "then") return (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
        return () => chain;
      },
    });
    return chain;
  };
  const admin = {
    rpc: (_name: string, args: Record<string, unknown>) => {
      calls.push(args);
      return Promise.resolve(answer);
    },
    from: table,
    auth: { admin: { getUserById: (id: string) => Promise.resolve({ data: { user: { email: `${id.slice(-4)}@example.com` } }, error: null }) } },
  } as unknown as SupabaseClient;
  const deps = {
    env: (k: string) => ({ EMAIL_API_KEY: "key", EMAIL_FROM: "Mesita <no-reply@example.com>" })[k],
    fetchFn: ((_url: string, init: { body: string }) => {
      if (broken) return Promise.reject(new Error("provider is down"));
      const body = JSON.parse(init.body) as { to: string[]; subject: string };
      sent.push({ to: body.to[0], subject: body.subject });
      return Promise.resolve(new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
    }) as unknown as typeof fetch,
  };
  const user = { id: STAFF, email: "sam@example.com", emailLower: "sam@example.com" } as unknown as AuthedUser;
  return { run: () => transferPlace({ admin, user }, { placeId: PLACE, managerId: SEAT }, deps), sent, calls };
}
const done = { ok: true, code: "ok", from: OLD_OWNER, owed_cents: 22000, currency: "mxn", ended: [EDITOR] };

Deno.test("a transfer emails the old owner and each person whose seat ended, and names its actor", async () => {
  const w = world({ data: done, error: null });
  const res = await w.run();
  assertEquals([res.status, await res.json()], [200, { ok: true, already: false }]);
  assertEquals(w.calls[0].p_actor, STAFF);
  assertEquals(w.sent.map((e) => e.to).sort(), ["bbbb@example.com", "cccc@example.com"]);
  assertEquals(w.sent.find((e) => e.to === "bbbb@example.com")?.subject, "Mesita has a new owner on Mesita");
});

Deno.test("it answers ok when the ledger and the email provider are down", async () => {
  const res = await world({ data: done, error: null }, true).run();
  assertEquals([res.status, await res.json()], [200, { ok: true, already: false }]);
});

Deno.test("a repeat answers ok, already, and emails nobody again", async () => {
  const w = world({ data: { ...done, already: true, ended: [] }, error: null });
  assertEquals(await (await w.run()).json(), { ok: true, already: true });
  assertEquals(w.sent.length, 0);
});

Deno.test("a database error is never shown, and does not claim nothing changed", async () => {
  const res = await world({ data: null, error: { message: 'duplicate key value violates "place_members_one_owner"' } }).run();
  const body = await res.json();
  assertEquals([res.status, body.error], [500, "We could not confirm this. Reload before trying again."]);
  assertEquals(typeof body.request_id, "string");
});

Deno.test("a refusal has its own sentence", async () => {
  for (const code of ["not_an_editor", "in_flight"]) {
    const w = world({ data: { ok: false, code }, error: null });
    const res = await w.run();
    const body = await res.json();
    assertEquals([res.status, body.code, w.sent.length], [409, code, 0]);
    assertEquals(body.error.startsWith("We could not"), false);
  }
});

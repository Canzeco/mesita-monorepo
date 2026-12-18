// admin-verifications-list (MESITA-5674) hands the admin console every pending
// ownership request, with a guest's WhatsApp number in each. Auth: only a
// super-admin may read it, and nothing is read for anyone else.
//
// No network: global fetch is stubbed, so the session lookup, the
// super_admins read and the three PostgREST reads answer from here.

import { assertEquals } from "jsr:@std/assert@1";
import { handleAdminVerificationsList } from "./place-verification.ts";

const ENV = {
  SUPABASE_URL: "https://stub.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
};
const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "ops@example.com",
  phone: "",
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const PLACE = "00000000-0000-4000-8000-0000000000a1";
const GUEST = "00000000-0000-4000-8000-0000000000c1";
const REQUEST_ROWS = [
  { id: "r1", place_id: PLACE, consumer_id: GUEST, name: "Ana", role: "Owner", contact: "+525512345678", note: null, created_at: "2026-12-01T10:00:00Z" },
  { id: "r2", place_id: PLACE, consumer_id: GUEST, name: "Ana", role: "Manager", contact: "55 8765 4321", note: "evenings", created_at: "2026-12-02T10:00:00Z" },
];

async function call(
  stub: { session: boolean; superAdmin: boolean; requests?: Array<Record<string, unknown>> },
): Promise<{ res: Response; calls: URL[] }> {
  const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  const calls: URL[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    const reply = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    switch (url.pathname) {
      case "/auth/v1/user":
        return stub.session ? reply(USER) : reply({ code: 401, error_code: "bad_jwt", msg: "invalid JWT" }, 401);
      case "/rest/v1/super_admins":
        return reply(stub.superAdmin ? [{ email: USER.email, user_id: USER.id }] : []);
      case "/rest/v1/place_verification_requests":
        // The history read (MESITA-7323) asks for the decided rows.
        if (url.searchParams.get("status") !== "eq.pending") {
          return reply([{ id: "d1", place_id: PLACE, name: "Leo", role: "Owner", status: "rejected", reviewer_email: "ops@example.com", decision_note: "not the owner", decided_at: "2026-12-03T10:00:00Z" }]);
        }
        return reply(stub.requests ?? REQUEST_ROWS);
      case "/rest/v1/consumers":
        return reply([{ id: GUEST, first_name: "Ana", last_name: "Ruiz", phone: "+525512345678", code: "M-7" }]);
      case "/rest/v1/places":
        return reply([{ id: PLACE, name: "Casa Ana" }]);
      case "/rest/v1/place_members":
        return reply([]);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const req = new Request("https://ef.test/admin-verifications-list", { method: "POST", headers: { Authorization: "Bearer jwt" } });
    return { res: await handleAdminVerificationsList(req), calls };
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("a signed-in caller who is not a super-admin gets 403 and no request is read", async () => {
  const { res, calls } = await call({ session: true, superAdmin: false });
  assertEquals(res.status, 403);
  assertEquals(await res.json(), { ok: false, error: "Not a super-admin" });
  assertEquals(calls.map((u) => u.pathname), ["/auth/v1/user", "/rest/v1/super_admins"]);
});

Deno.test("a rejected session gets 401 and no request is read", async () => {
  const { res, calls } = await call({ session: false, superAdmin: true });
  assertEquals(res.status, 401);
  await res.body?.cancel();
  assertEquals(calls.map((u) => u.pathname), ["/auth/v1/user"]);
});

Deno.test("a super-admin reads the pending requests oldest first, each with place name and contact number", async () => {
  const { res, calls } = await call({ session: true, superAdmin: true });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ok, true);
  assertEquals(
    body.pending.map((p: Record<string, unknown>) => [p.id, p.place_id, p.place_name, p.name, p.role, p.contact, p.note, p.created_at]),
    [
      ["r1", PLACE, "Casa Ana", "Ana", "Owner", "+525512345678", null, "2026-12-01T10:00:00Z"],
      ["r2", PLACE, "Casa Ana", "Ana", "Manager", "55 8765 4321", "evenings", "2026-12-02T10:00:00Z"],
    ],
  );
  // An E.164 contact opens its own chat; one typed before MESITA-5909 gets no
  // link, since a guessed country could open a stranger's WhatsApp.
  assertEquals(body.pending.map((p: Record<string, unknown>) => p.whatsapp_url), ["https://wa.me/525512345678", null]);
  assertEquals(body.more, false);
  assertEquals(body.decided, [
    { id: "d1", place_id: PLACE, place_name: "Casa Ana", name: "Leo", role: "Owner", status: "rejected", reviewer_email: "ops@example.com", decision_note: "not the owner", decided_at: "2026-12-03T10:00:00Z" },
  ]);
  const read = calls.find((u) => u.pathname === "/rest/v1/place_verification_requests" && u.searchParams.get("status") === "eq.pending")!;
  assertEquals(read.searchParams.get("status"), "eq.pending");
  assertEquals(read.searchParams.get("order"), "created_at.asc");
  // One past the cap, so the console knows whether more are waiting.
  assertEquals(read.searchParams.get("limit"), "201");
});

Deno.test("more is true only when a request past the 200 shown is waiting", async () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...REQUEST_ROWS[0], id: `r${i}`, created_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() }));
  const exactly = await (await call({ session: true, superAdmin: true, requests: rows(200) })).res.json();
  assertEquals([exactly.pending.length, exactly.more], [200, false]);
  const over = await (await call({ session: true, superAdmin: true, requests: rows(201) })).res.json();
  assertEquals([over.pending.length, over.more], [200, true]);
  assertEquals(over.pending.at(-1).id, "r199");
});

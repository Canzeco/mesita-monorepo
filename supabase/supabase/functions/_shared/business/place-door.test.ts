// The door of every business-* function that names a place: a stranger is
// refused before their body is judged, and a bad place_id answers the exact
// reply the apps read.
import { assertEquals } from "jsr:@std/assert@1";
import { requireBusinessPlace } from "./place-door.ts";

const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "owner@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  phone: "",
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: {},
  identities: [{ provider: "google", identity_data: { email: "owner@example.com" } }],
  created_at: "2026-01-01T00:00:00Z",
};
const PLACE = "00000000-0000-4000-8000-0000000000aa";

async function open(signedIn: boolean, body: string, code?: string) {
  const env = { SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
  const saved = Object.keys(env).map((k) => [k, Deno.env.get(k)] as const);
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  const realFetch = globalThis.fetch;
  globalThis.fetch = () =>
    Promise.resolve(Response.json(signedIn ? USER : { code: 401, error_code: "bad_jwt", msg: "invalid JWT" }, { status: signedIn ? 200 : 401 }));
  try {
    const req = new Request("https://stub.supabase.co/functions/v1/business-team-get", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body,
    });
    return await requireBusinessPlace(req, code);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of saved) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

async function reply(res: Awaited<ReturnType<typeof open>>) {
  return res instanceof Response ? [res.status, await res.json()] : res;
}

Deno.test("no session is a 401 whatever the body says", async () => {
  const res = await open(false, "not json");
  assertEquals(res instanceof Response && res.status, 401);
});

Deno.test("a bad place_id is a 400, with a code only where the function asks for one", async () => {
  const error = "place_id must be a Mesita place id";
  assertEquals(await reply(await open(true, `{"place_id":"x"}`)), [400, { ok: false, error }]);
  assertEquals(await reply(await open(true, `{}`, "invalid")), [400, { ok: false, code: "invalid", error }]);
});

Deno.test("a good request opens with the caller, the body and the place", async () => {
  const res = await open(true, `{"place_id":"${PLACE}","role":"editor"}`);
  if (res instanceof Response) throw new Error(`refused ${res.status}`);
  assertEquals([res.user.id, res.placeId, res.body.role], [USER.id, PLACE, "editor"]);
});

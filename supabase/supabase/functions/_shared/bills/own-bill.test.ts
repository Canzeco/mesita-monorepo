// MESITA-6774 (auth, money): a guest is never their own waiter. The guest's
// phone holds its own QR token (consumer-pay-code-get answers its url), and the
// waiter's doors sign no one in. These run the four real handlers
// (service-sign-in, service-bill-open, service-bill-send, service-bill-close)
// against a fake Supabase behind fetch: a caller holding the QR token and no
// session completes every waiter step (what the issue found), and the same
// calls carrying the guest's own session are refused 403 own_bill before any
// bill function runs. pay_bill_* themselves are pgTAP's.
//
// MESITA-6780: the sessionless caller is closed too. service-sign-in gives a
// waiter's key only to a phone the place's owner paired (a live phone key in
// place_waiter_phones), so a call holding only the guest's QR token, with no
// session, gets 403 pair_needed and cannot open, send or Receive a bill.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { hashPayCode, mintPayCode } from "./pay-bill-input.ts";
import { mintScanToken, scanTokenSecret } from "./scan-token.ts";
import { hashPhoneKey, mintPhoneKey } from "./waiter-phones.ts";

const URL_BASE = "http://supabase.fake";
const ANON = "anon-key";
const SERVICE = "service-key";
const GUEST = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PLACE = "33333333-3333-4333-8333-333333333333";
const BILL = "44444444-4444-4444-8444-444444444444";

function b64url(s: string): string {
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
/** A session-shaped bearer; the fake Auth server says whose it is. */
const jwt = (sub: string) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify({ sub, role: "authenticated" }))}.sig`;
const SESSIONS = new Map([[jwt(GUEST), GUEST], [jwt(OTHER), OTHER]]);

// ── The fake Supabase ───────────────────────────────────────────────────────

/** phones: the live paired phones' key hashes, by place. */
type State = { codeHash: string; rpcs: string[]; phones: Map<string, string> };
let state: State = { codeHash: "", rpcs: [], phones: new Map() };

const billRow = () => ({
  id: BILL, consumer_id: GUEST, place_id: PLACE, livemode: false, currency: "mxn", status: "sent", version: 1,
  bill_cents: 100000, tip_cents: 0, expires_at: new Date(Date.now() + 600_000).toISOString(),
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  received_version: null, took_cents: null, left_by: null, deadline_at: new Date(Date.now() + 600_000).toISOString(),
  ended_by: null, not_mine: false, quote: null, tender: null, credit_cents: null, cash_cents: null, card_cents: null,
  held_at: null, charging_at: null, paid_at: null, needs_review_at: null, ending_at: null, end_reason: null, ticket: null,
});

const RPC: Record<string, () => unknown> = {
  pay_code_place: () => ({ ok: true, place_id: PLACE }),
  pay_bill_open: () => ({ ok: true, outcome: "opened", bill_id: BILL }),
  pay_bill_send: () => ({ ok: true, outcome: "sent", version: 2 }),
  // "ready": the Receive is in and waits for the guest's Pay (no push in the background).
  pay_bill_receive: () => ({ ok: true, outcome: "ready" }),
};

function rows(table: string, q: URLSearchParams): unknown[] {
  if (table === "pay_bills") return q.get("id") === `eq.${BILL}` ? [billRow()] : [];
  if (table === "pay_codes") {
    const or = q.get("or") ?? "";
    return state.codeHash && or.includes(`token_hash.eq.${state.codeHash}`) ? [{ consumer_id: GUEST }] : [];
  }
  if (table === "place_waiter_phones") {
    const asked = (q.get("key_hash") ?? "").replace(/^in\.\(/, "").replace(/\)$/, "").split(",");
    return [...state.phones].filter(([hash, place]) => asked.includes(hash) && q.get("place_id") === `eq.${place}` && q.get("removed_at") === "is.null")
      .map(([hash]) => ({ id: `phone-${hash.slice(0, 8)}` }));
  }
  if (table.startsWith("places") || table === "place_profiles") {
    return [{ id: PLACE, name: "Fonda", state: "active", status: "active", currency: "mxn", boost_tier: 0, profile_photo: null }];
  }
  return [];
}

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return Promise.resolve(answer(input, init));
}

function answer(input: string | URL | Request, init?: RequestInit): Response {
  const req = input instanceof Request ? input : new Request(input, init);
  const url = new URL(req.url);
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.pathname === "/auth/v1/user") {
    const id = SESSIONS.get((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
    return id ? reply({ id, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} }) : reply({ msg: "bad jwt" }, 401);
  }
  const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/);
  if (rpc) {
    state.rpcs.push(rpc[1]);
    const answer = RPC[rpc[1]];
    return answer ? reply(answer()) : reply({ message: `no fake for ${rpc[1]}` }, 400);
  }
  const table = url.pathname.match(/^\/rest\/v1\/(.+)$/);
  if (table && req.method === "GET") {
    const found = rows(table[1], url.searchParams);
    if ((req.headers.get("Accept") ?? "").includes("vnd.pgrst.object")) {
      return found.length ? reply(found[0]) : reply({ code: "PGRST116", message: "no rows" }, 406);
    }
    return reply(found);
  }
  return reply({}); // broadcasts and anything else: accepted, ignored
}

// ── The real handlers ───────────────────────────────────────────────────────

type Handler = (req: Request) => Response | Promise<Response>;
const handlers = new Map<string, Handler>();

async function loadHandlers(): Promise<void> {
  if (handlers.size) return;
  const serve = Deno.serve;
  for (const name of ["service-sign-in", "service-bill-open", "service-bill-send", "service-bill-close"]) {
    // deno-lint-ignore no-explicit-any
    (Deno as any).serve = (_opts: unknown, h: Handler) => {
      handlers.set(name, h);
      return { finished: Promise.resolve(), shutdown: () => Promise.resolve(), ref() {}, unref() {}, addr: {} };
    };
    await import(`../../${name}/index.ts`);
  }
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = serve;
}

async function withFakes(fn: () => Promise<void>): Promise<void> {
  const keys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWKS", "SCAN_TOKEN_SECRET"];
  const saved = new Map(keys.map((k) => [k, Deno.env.get(k)]));
  const realFetch = globalThis.fetch;
  Deno.env.set("SUPABASE_URL", URL_BASE);
  Deno.env.set("SUPABASE_ANON_KEY", ANON);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
  Deno.env.delete("SUPABASE_JWKS");
  Deno.env.delete("SCAN_TOKEN_SECRET");
  globalThis.fetch = fakeFetch;
  try {
    await loadHandlers();
    await fn();
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of saved) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

/** One call to a door; `bearer` is a session, or the project key as the waiter's page sends. */
async function call(name: string, body: Record<string, unknown>, bearer = ANON): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await handlers.get(name)!(
    new Request(`${URL_BASE}/functions/v1/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${bearer}`, apikey: ANON },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, body: await res.json() };
}

/** A fresh QR the guest's phone holds, a waiter's key for its place, and the
 *  key of a waiter phone the owner paired with the place. */
async function setup(): Promise<{ token: string; staffToken: string; phoneKey: string }> {
  const { token } = mintPayCode();
  const phoneKey = mintPhoneKey();
  state = { codeHash: await hashPayCode(token), rpcs: [], phones: new Map([[await hashPhoneKey(phoneKey), PLACE]]) };
  return { token, phoneKey, staffToken: await mintScanToken(scanTokenSecret(SERVICE), PLACE, 0, Date.now()) };
}

// ── The tests ───────────────────────────────────────────────────────────────

Deno.test("MESITA-6780: a paired waiter phone, with no session, completes every waiter step (a real waiter still works)", () =>
  withFakes(async () => {
    const { token, phoneKey } = await setup();
    const signIn = await call("service-sign-in", { token, phone_keys: [phoneKey] });
    assertEquals(signIn.status, 200);
    const staffToken = String(signIn.body.staff_token);
    assertEquals((await call("service-bill-open", { token, place_id: PLACE, staff_token: staffToken })).body.outcome, "opened");
    assertEquals((await call("service-bill-send", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, version: 1, bill_cents: 100000, tip_cents: 0 })).body.outcome, "sent");
    assertEquals((await call("service-bill-close", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, action: "receive", version: 2 })).body.outcome, "ready");
    assertEquals(state.rpcs, ["pay_code_place", "pay_bill_open", "pay_bill_send", "pay_bill_receive"]);
  }));

Deno.test("MESITA-6774: another person's session is not the guest: the waiter steps go through on a paired phone (auth)", () =>
  withFakes(async () => {
    const { token, staffToken, phoneKey } = await setup();
    const other = jwt(OTHER);
    assertEquals((await call("service-sign-in", { token, phone_keys: [phoneKey] }, other)).status, 200);
    assertEquals((await call("service-bill-open", { token, place_id: PLACE, staff_token: staffToken }, other)).status, 200);
    assertEquals((await call("service-bill-close", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, action: "receive", version: 2 }, other)).status, 200);
  }));

Deno.test("MESITA-6774: the guest's own session gets no waiter's key for their own QR or bill (auth)", () =>
  withFakes(async () => {
    const { token } = await setup();
    const byQr = await call("service-sign-in", { token }, jwt(GUEST));
    assertEquals([byQr.status, byQr.body.code, byQr.body.staff_token], [403, "own_bill", undefined]);
    const byBill = await call("service-sign-in", { bill_id: BILL }, jwt(GUEST));
    assertEquals([byBill.status, byBill.body.code], [403, "own_bill"]);
    assertEquals(state.rpcs, []);
  }));

Deno.test("MESITA-6774: the guest's own session cannot open, send, Receive or waiter-cancel their own bill, even with a waiter's key (auth, money)", () =>
  withFakes(async () => {
    const { token, staffToken } = await setup();
    const g = jwt(GUEST);
    const steps: [string, Record<string, unknown>][] = [
      ["service-bill-open", { token, place_id: PLACE, staff_token: staffToken }],
      ["service-bill-open", { again_bill_id: BILL, place_id: PLACE, staff_token: staffToken }],
      ["service-bill-send", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, version: 1, bill_cents: 100000, tip_cents: 0 }],
      ["service-bill-close", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, action: "receive", version: 2 }],
      ["service-bill-close", { bill_id: BILL, place_id: PLACE, staff_token: staffToken, action: "cancel", reason: "other" }],
    ];
    for (const [name, body] of steps) {
      const r = await call(name, body, g);
      assertEquals([name, r.status, r.body.code], [name, 403, "own_bill"]);
      assert(typeof r.body.error === "string" && r.body.error.length > 0);
    }
    // No bill function ran: nothing opened, sent, received or ended.
    assertEquals(state.rpcs, []);
  }));

Deno.test("MESITA-6780: the guest's QR token alone, with no session and no paired phone, cannot sign in, open, send or Receive (auth, money)", () =>
  withFakes(async () => {
    const { token } = await setup();
    // No phone key, a made-up one, and another place's real one: no waiter's key.
    const otherPlacePhone = mintPhoneKey();
    state.phones.set(await hashPhoneKey(otherPlacePhone), "55555555-5555-4555-8555-555555555555");
    for (const phone_keys of [undefined, [], [mintPhoneKey()], [otherPlacePhone], ["not-a-key"]]) {
      for (const by of [{ token }, { bill_id: BILL }]) {
        const r = await call("service-sign-in", { ...by, phone_keys });
        assertEquals([r.status, r.body.code, r.body.staff_token], [403, "pair_needed", undefined]);
      }
    }
    // Without the key there is nothing to carry: every bill door wants it.
    const steps: [string, Record<string, unknown>][] = [
      ["service-bill-open", { token, place_id: PLACE }],
      ["service-bill-send", { bill_id: BILL, place_id: PLACE, version: 1, bill_cents: 100000, tip_cents: 0 }],
      ["service-bill-close", { bill_id: BILL, place_id: PLACE, action: "receive", version: 2 }],
    ];
    for (const [name, body] of steps) {
      const r = await call(name, body);
      assertEquals([name, r.status, r.body.code], [name, 403, "scan_needed"]);
    }
    assert(!state.rpcs.some((n) => n.startsWith("pay_bill_")), `no bill function ran: ${state.rpcs}`);
  }));

Deno.test("MESITA-6780: a removed waiter phone gets no waiter's key (auth)", () =>
  withFakes(async () => {
    const { token, phoneKey } = await setup();
    assertEquals((await call("service-sign-in", { token, phone_keys: [phoneKey] })).status, 200);
    state.phones.clear(); // the owner removed it: removed_at is set, the row no longer reads live
    const r = await call("service-sign-in", { token, phone_keys: [phoneKey] });
    assertEquals([r.status, r.body.code], [403, "pair_needed"]);
  }));

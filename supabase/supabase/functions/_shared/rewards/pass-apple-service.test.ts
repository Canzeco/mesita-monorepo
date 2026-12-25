// Who may touch a wallet pass (MESITA-7706). Apple Wallet calls these doors
// with no session, so the pass's own token is the only lock. Pinned here:
// a wrong token is refused before anything is read; one card's token opens no
// other card; a token from before the card's code was ended is refused; a
// phone removes its own registration and no other; without Apple's secrets
// every door answers 503 with `not_configured` and nothing else, and the
// names stay in the server log; the log door counts what arrives and keeps
// none of it.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { passAuthToken } from "./card-code.ts";
import { LOG_MAX_BYTES, type PassServiceDeps, servePassService } from "./pass-apple-service.ts";
import { appleSigner, googleSigner, walletsConfigured } from "./pass-config.ts";
import { TEST_PASS_TYPE, testAppleSecrets } from "./pass.fixtures.ts";
import type { MembershipRow } from "./rewards.ts";

const SECRET = "s";
const ANA = "11111111-2222-4333-8444-555555555555";
const BETO = "22222222-2222-4333-8444-555555555555";
const PHONE_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PHONE_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const BASE = "https://x.supabase.co/functions/v1/public-reward-pass-serve/v1";

const card = (id: string, over: Partial<MembershipRow> = {}): MembershipRow => ({
  id, place_id: "p", consumer_id: `guest-of-${id}`, visits: 3, visits_to_fill: 8, cycle: 1, last_visit_day: null,
  full_at: null, code_epoch: 0, joined_at: "t", left_at: null, updated_at: "2026-12-24T12:00:00.500Z", ...over,
});

/** The doors over two cards and a registry in memory. `steps` is what ran. */
function service(over: Partial<PassServiceDeps> = {}, cards: MembershipRow[] = [card(ANA), card(BETO)]) {
  const steps: string[] = [];
  const logged: Record<string, unknown>[] = [];
  const registry = new Set<string>();
  const deps: PassServiceDeps = {
    passType: () => Promise.resolve(TEST_PASS_TYPE),
    secret: () => SECRET,
    readMembership: (id) => {
      steps.push("readMembership");
      return Promise.resolve(cards.find((c) => c.id === id) ?? null);
    },
    register: (device, id) => {
      steps.push("register");
      const key = `${device} ${id}`;
      const created = !registry.has(key);
      registry.add(key);
      return Promise.resolve(created);
    },
    unregister: (device, id) => {
      steps.push("unregister");
      registry.delete(`${device} ${id}`);
      return Promise.resolve();
    },
    devicePasses: (device) => Promise.resolve(cards.filter((c) => registry.has(`${device} ${c.id}`)).map((c) => ({ membershipId: c.id, updatedAt: c.updated_at! }))),
    pass: (m) => {
      steps.push("pass");
      return Promise.resolve({ pkpass: new TextEncoder().encode(`pass of ${m.id}`), whole: true });
    },
    log: (line) => logged.push(line),
    ...over,
  };
  const call = (method: string, path: string, init: { token?: string; body?: BodyInit; headers?: Record<string, string> } = {}) =>
    servePassService(deps, new Request(`${BASE}/${path}`, {
      method,
      body: init.body,
      headers: { ...(init.token ? { Authorization: `ApplePass ${init.token}` } : {}), ...init.headers },
      ...(init.body instanceof ReadableStream ? { duplex: "half" } : {}),
    } as RequestInit));
  return { call, steps, logged, registry };
}

const tokenOf = (id: string, epoch = 0) => passAuthToken(SECRET, id, epoch);
const registration = (device: string, id: string) => `devices/${device}/registrations/${TEST_PASS_TYPE}/${id}`;
const pushBody = JSON.stringify({ pushToken: "0123456789abcdef0123456789abcdef" });

Deno.test("WRONG TOKEN: refused at every door that asks one, before the card is read", async () => {
  const good = await tokenOf(ANA);
  const wrong = [undefined, "", "nope", good.slice(0, -1) + (good.endsWith("A") ? "B" : "A"), await passAuthToken("another-key", ANA, 0)];
  for (const token of wrong) {
    const s = service();
    assertEquals((await s.call("POST", registration(PHONE_A, ANA), { token, body: pushBody })).status, 401, `register with ${token}`);
    assertEquals((await s.call("DELETE", registration(PHONE_A, ANA), { token })).status, 401, `unregister with ${token}`);
    assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token })).status, 401, `the pass with ${token}`);
    assertEquals(s.steps, [], "a forged token costs no read and writes nothing");
  }
  // The same token as a Bearer, or for a pass type that is not Mesita's.
  const s = service();
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { headers: { Authorization: `Bearer ${good}` } })).status, 401);
  assertEquals((await s.call("GET", `passes/pass.com.other/${ANA}`, { token: good })).status, 401);
  assertEquals(s.steps, []);
});

Deno.test("ANOTHER GUEST'S CARD: a valid token opens its own serial and no other", async () => {
  const s = service();
  const anas = await tokenOf(ANA);
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token: anas })).status, 200, "her own pass");
  s.steps.length = 0;
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${BETO}`, { token: anas })).status, 401, "his pass, with her token");
  assertEquals((await s.call("POST", registration(PHONE_A, BETO), { token: anas, body: pushBody })).status, 401, "registering for his card");
  assertEquals((await s.call("DELETE", registration(PHONE_A, BETO), { token: anas })).status, 401, "unregistering his phone");
  assertEquals(s.steps, [], "and nothing of his is read or written");
  assertEquals(s.registry.size, 0);
});

Deno.test("AN ENDED CODE: a token made before the card's epoch moved is refused", async () => {
  const s = service({}, [card(ANA, { code_epoch: 1 })]);
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token: await tokenOf(ANA, 0) })).status, 401);
  assertEquals(s.steps, ["readMembership"], "the token was ours, so the card was read, and its epoch said no");
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token: await tokenOf(ANA, 1) })).status, 200);
  // A serial that names no card.
  const gone = "33333333-2222-4333-8444-555555555555";
  assertEquals((await s.call("GET", `passes/${TEST_PASS_TYPE}/${gone}`, { token: await tokenOf(gone) })).status, 401);
});

Deno.test("UNREGISTER: a phone removes its own registration for that card, and no other", async () => {
  const s = service();
  const [anas, betos] = [await tokenOf(ANA), await tokenOf(BETO)];
  assertEquals((await s.call("POST", registration(PHONE_A, ANA), { token: anas, body: pushBody })).status, 201, "registered");
  assertEquals((await s.call("POST", registration(PHONE_A, ANA), { token: anas, body: pushBody })).status, 200, "already registered");
  await s.call("POST", registration(PHONE_B, ANA), { token: anas, body: pushBody });
  await s.call("POST", registration(PHONE_A, BETO), { token: betos, body: pushBody });
  assertEquals(s.registry.size, 3);

  assertEquals((await s.call("DELETE", registration(PHONE_A, ANA), { token: anas })).status, 200);
  assertEquals([...s.registry].sort(), [`${PHONE_A} ${BETO}`, `${PHONE_B} ${ANA}`], "the other phone and the other card stay");

  // A push token that is not one writes nothing.
  for (const body of ["{}", "not json", JSON.stringify({ pushToken: "../../x" }), "x".repeat(5000)]) {
    assertEquals((await s.call("POST", registration(PHONE_B, BETO), { token: betos, body })).status, 400);
  }
  assertEquals(s.registry.size, 2);
});

Deno.test("WHAT CHANGED and THE PASS: only a phone's own cards, only when newer", async () => {
  const s = service();
  await s.call("POST", registration(PHONE_A, ANA), { token: await tokenOf(ANA), body: pushBody });
  const at = Date.parse("2026-12-24T12:00:00.500Z");
  const listed = await s.call("GET", `devices/${PHONE_A}/registrations/${TEST_PASS_TYPE}`);
  assertEquals([listed.status, await listed.json()], [200, { serialNumbers: [ANA], lastUpdated: String(at) }]);
  assertEquals((await s.call("GET", `devices/${PHONE_A}/registrations/${TEST_PASS_TYPE}?passesUpdatedSince=${at}`)).status, 204, "nothing newer than its own tag");
  assertEquals((await s.call("GET", `devices/${PHONE_B}/registrations/${TEST_PASS_TYPE}`)).status, 204, "a phone with no card hears of none");

  const pass = await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token: await tokenOf(ANA) });
  assertEquals([pass.status, pass.headers.get("content-type"), pass.headers.get("last-modified")], [200, "application/vnd.apple.pkpass", "Thu, 24 Dec 2026 12:00:00 GMT"]);
  assertEquals(await pass.text(), `pass of ${ANA}`);
  const same = await s.call("GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token: await tokenOf(ANA), headers: { "If-Modified-Since": "Thu, 24 Dec 2026 12:00:00 GMT" } });
  assertEquals(same.status, 304);
});

Deno.test("NOT CONFIGURED: every door answers 503 with the code alone, and the names go to the log", async () => {
  const lines: string[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    const refusal = await appleSigner("public-reward-pass-serve", () => undefined);
    assert(refusal instanceof Response);
    const s = service({ passType: () => appleSigner("public-reward-pass-serve", () => undefined).then((r) => r instanceof Response ? r : r.passTypeId) });
    const token = await tokenOf(ANA);
    const calls: [string, string, { token?: string; body?: string }][] = [
      ["POST", registration(PHONE_A, ANA), { token, body: pushBody }],
      ["DELETE", registration(PHONE_A, ANA), { token }],
      ["GET", `devices/${PHONE_A}/registrations/${TEST_PASS_TYPE}`, {}],
      ["GET", `passes/${TEST_PASS_TYPE}/${ANA}`, { token }],
      ["POST", "log", { body: JSON.stringify({ logs: ["x"] }) }],
    ];
    for (const [method, path, init] of calls) {
      const res = await s.call(method, path, init);
      assertEquals([res.status, await res.text()], [503, '{"ok":false,"code":"not_configured"}'], `${method} ${path}`);
    }
    assertEquals(s.steps, [], "nothing is read or written without the secrets");
    assertEquals(s.logged, []);
    const google = await googleSigner("consumer-reward-pass-get", (n) => (n === "GOOGLE_WALLET_ISSUER_ID" ? "3388000000012345678" : undefined));
    assert(google instanceof Response);
    assertEquals([google.status, await google.text()], [503, '{"ok":false,"code":"not_configured"}']);
  } finally {
    console.error = error;
  }
  const log = lines.join("\n");
  for (const name of ["APPLE_PASS_CERT_PEM", "APPLE_PASS_KEY_PEM", "APPLE_WWDR_CERT_PEM", "MESITA-7734", "GOOGLE_WALLET_SERVICE_ACCOUNT_JSON", "MESITA-7735"]) assert(log.includes(name), `the log names ${name}`);
  assert(!log.includes("GOOGLE_WALLET_ISSUER_ID"), "a secret that is set is not called missing");
  assertEquals(walletsConfigured(() => undefined), { apple: false, google: false });
});

Deno.test("NOT CONFIGURED: secrets that are set and do not read are refused the same way, and no value is logged", async () => {
  const secrets = await testAppleSecrets();
  const other = await testAppleSecrets();
  const values: Record<string, string> = { APPLE_PASS_CERT_PEM: secrets.pem.cert, APPLE_PASS_KEY_PEM: other.pem.key, APPLE_WWDR_CERT_PEM: secrets.pem.wwdr };
  const lines: string[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    const refusal = await appleSigner("public-reward-pass-serve", (n) => values[n]);
    assert(refusal instanceof Response);
    assertEquals([refusal.status, await refusal.text()], [503, '{"ok":false,"code":"not_configured"}']);
    assertEquals(walletsConfigured((n) => values[n]).apple, true, "set is all the card's read looks at");
  } finally {
    console.error = error;
  }
  assert(lines.join("\n").includes("not the certificate's key"), "the log says why");
  for (const value of Object.values(values)) assert(!lines.join("\n").includes(value.split("\n")[1]), "and quotes no secret");
  // The same three, matching, make a signer.
  const signer = await appleSigner("public-reward-pass-serve", (n) => ({ ...values, APPLE_PASS_KEY_PEM: secrets.pem.key })[n]);
  assert(!(signer instanceof Response) && signer.passTypeId === TEST_PASS_TYPE);
});

Deno.test("THE LOG DOOR: bounded, and nothing a caller typed reaches the log", async () => {
  const s = service();
  const typed = "guest-typed <script> 55 5555 5555";
  assertEquals((await s.call("POST", "log", { body: JSON.stringify({ logs: [typed, typed] }) })).status, 200);
  assertEquals((await s.call("POST", "log", { body: typed })).status, 200, "not JSON is counted too");
  assertEquals(s.logged.map((l) => Object.keys(l).sort()), [["bytes", "door", "entries"], ["bytes", "door", "entries"]]);
  assertEquals(s.logged.map((l) => l.entries), [2, 0]);
  assert(!JSON.stringify(s.logged).includes("guest-typed"));

  assertEquals((await s.call("POST", "log", { body: "x".repeat(LOG_MAX_BYTES + 1) })).status, 413, "over the limit by its declared length");
  // A body that declares no length is still read only up to the limit.
  const stream = new ReadableStream<Uint8Array>({ start: (c) => { for (let i = 0; i < 5; i += 1) c.enqueue(new Uint8Array(LOG_MAX_BYTES / 4)); c.close(); } });
  assertEquals((await s.call("POST", "log", { body: stream })).status, 413);
  assertEquals(s.logged.length, 2, "an oversized body logs nothing");
  assertEquals((await s.call("GET", "log")).status, 404);
  assertEquals((await s.call("GET", "anything/else")).status, 404);
});

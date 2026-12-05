// The partner-code check's promises (MESITA-5716): any case reads as the
// stored code; unknown, malformed and deactivated codes do not exist; a code
// past its expiry has expired; a partner never gets their own discount; the
// limit refuses with 429 and names the account; and nothing about the
// partner leaves the server.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import {
  answerPartnerCodeCheck,
  checkPartnerCode,
  normalizePartnerCode,
  PARTNER_COMMISSION_PERCENT,
  PARTNER_DISCOUNT_PERCENT,
} from "./code.ts";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const PAYER = "11111111-1111-4111-8111-111111111111";
const PARTNER_ACCOUNT = "22222222-2222-4222-8222-222222222222";
const PLACE = "33333333-3333-4333-8333-333333333333";

type Row = {
  code: string;
  expires_at: string;
  deactivated_at: string | null;
  partner: { consumer_id: string | null; deactivated_at: string | null } | null;
};

function codeRow(over: Partial<Row> = {}): Row {
  return {
    code: "MESA2026",
    expires_at: "2027-06-01T00:00:00Z",
    deactivated_at: null,
    partner: { consumer_id: PARTNER_ACCOUNT, deactivated_at: null, ...(over.partner ?? {}) },
    ...over,
  };
}

/** A database holding these codes and these place owners. */
function db(codes: Row[], owners: Array<{ place_id: string; consumer_id: string; expires_at?: string }> = []) {
  return (op: FakeOp): FakeResult => {
    if (op.table === "partner_codes") {
      return { data: codes.find((c) => c.code === op.filters.code) ?? null };
    }
    if (op.table === "place_members") {
      const rows = owners.filter((o) => o.place_id === op.filters.place_id && o.consumer_id === op.filters.consumer_id && op.filters.role === "owner");
      return { data: rows.map((o) => ({ revoked_at: null, expires_at: o.expires_at ?? "infinity" })) };
    }
    return { data: null };
  };
}

const user = (id = PAYER) => ({ id, email: null, emailLower: null, phone: null, raw: {} }) as unknown as AuthedUser;

Deno.test("the deal's numbers: 10% off, 30% commission", () => {
  assertEquals(PARTNER_DISCOUNT_PERCENT, 10);
  assertEquals(PARTNER_COMMISSION_PERCENT, 30);
});

Deno.test("input in any case is trimmed and converted; a malformed string is no code", () => {
  assertEquals(normalizePartnerCode("mesa2026"), "MESA2026");
  assertEquals(normalizePartnerCode("  Mesa2026 "), "MESA2026");
  assertEquals(normalizePartnerCode("abc"), null);
  assertEquals(normalizePartnerCode("MESA 2026"), null);
  assertEquals(normalizePartnerCode("MESA-2026"), null);
  assertEquals(normalizePartnerCode("A".repeat(16)), null);
  assertEquals(normalizePartnerCode(42), null);
});

Deno.test("mesa2026 and MESA2026 both check as the stored MESA2026 with 10 off", async () => {
  for (const typed of ["mesa2026", "MESA2026", " Mesa2026 "]) {
    const { client, ops } = fakeAdmin({ table: db([codeRow()]) });
    const r = await checkPartnerCode(client, { code: typed, payerId: PAYER }, NOW);
    assertEquals(r, { status: "ok", code: "MESA2026", discountPercent: 10 });
    assertEquals(ops[0].filters.code, "MESA2026");
    assert(ops.every((o) => o.kind === "select"), "a check writes nothing");
  }
});

Deno.test("unknown, malformed and deactivated codes do not exist", async () => {
  const codes = [
    codeRow(),
    codeRow({ code: "OFFBYPATO", deactivated_at: "2026-12-01T00:00:00Z" }),
    codeRow({ code: "LEFTPROG", partner: { consumer_id: PARTNER_ACCOUNT, deactivated_at: "2026-12-01T00:00:00Z" } }),
  ];
  for (const typed of ["NOPE2026", "ab", "MESA 2026", "offbypato", "LEFTPROG"]) {
    const { client, ops } = fakeAdmin({ table: db(codes) });
    assertEquals(await checkPartnerCode(client, { code: typed, payerId: PAYER }, NOW), { status: "not_found" }, typed);
    if (typed === "ab" || typed === "MESA 2026") assertEquals(ops.length, 0, "a malformed string is not looked up");
  }
});

Deno.test("a code past expires_at has expired", async () => {
  const { client } = fakeAdmin({ table: db([codeRow({ expires_at: "2026-12-05T11:59:59Z" })]) });
  assertEquals(await checkPartnerCode(client, { code: "MESA2026", payerId: PAYER }, NOW), { status: "expired" });
  const atExpiry = fakeAdmin({ table: db([codeRow({ expires_at: "2026-12-05T12:00:00Z" })]) });
  assertEquals(await checkPartnerCode(atExpiry.client, { code: "MESA2026", payerId: PAYER }, NOW), { status: "expired" });
});

Deno.test("money: a partner checking their own code gets own_code", async () => {
  const { client } = fakeAdmin({ table: db([codeRow()]) });
  assertEquals(await checkPartnerCode(client, { code: "mesa2026", payerId: PARTNER_ACCOUNT, placeId: PLACE }, NOW), { status: "own_code" });
});

Deno.test("money: a code whose partner owns the place being paid for gets own_code", async () => {
  const { client, ops } = fakeAdmin({ table: db([codeRow()], [{ place_id: PLACE, consumer_id: PARTNER_ACCOUNT }]) });
  assertEquals(await checkPartnerCode(client, { code: "MESA2026", payerId: PAYER, placeId: PLACE }, NOW), { status: "own_code" });
  const members = ops.find((o) => o.table === "place_members");
  assertEquals(members?.filters, { place_id: PLACE, consumer_id: PARTNER_ACCOUNT, role: "owner", "revoked_at:is": null });
});

Deno.test("money: an ended ownership and another place do not block the code", async () => {
  const OTHER = "44444444-4444-4444-8444-444444444444";
  const ended = fakeAdmin({ table: db([codeRow()], [{ place_id: PLACE, consumer_id: PARTNER_ACCOUNT, expires_at: "2026-01-01T00:00:00Z" }]) });
  assertEquals((await checkPartnerCode(ended.client, { code: "MESA2026", payerId: PAYER, placeId: PLACE }, NOW)).status, "ok");
  const other = fakeAdmin({ table: db([codeRow()], [{ place_id: OTHER, consumer_id: PARTNER_ACCOUNT }]) });
  assertEquals((await checkPartnerCode(other.client, { code: "MESA2026", payerId: PAYER, placeId: PLACE }, NOW)).status, "ok");
});

Deno.test("a failed read throws, never answers not_found", async () => {
  const { client } = fakeAdmin({ table: () => ({ error: { message: "down" } }) });
  let threw = false;
  try {
    await checkPartnerCode(client, { code: "MESA2026", payerId: PAYER }, NOW);
  } catch {
    threw = true;
  }
  assert(threw);
});

Deno.test("the reply: ok carries the code and the percent, never the partner", async () => {
  const { client, rpcs } = fakeAdmin({ table: db([codeRow({ expires_at: "2099-01-01T00:00:00Z" })]) });
  const res = await answerPartnerCodeCheck(client, user(), { code: "mesa2026" }, "consumer-partner-code-check");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body, { ok: true, code: "ok", partner_code: "MESA2026", discount_percent: 10 });
  assert(!JSON.stringify(body).includes(PARTNER_ACCOUNT));
  assertEquals(rpcs, [{ name: "limit_take", args: { p_key: "partner_code_checks_per_session", p_subject: PAYER } }]);
});

Deno.test("the reply: refusals carry the word and both sentences", async () => {
  const { client } = fakeAdmin({ table: db([codeRow({ expires_at: "2020-01-01T00:00:00Z" })]) });
  const expired = await (await answerPartnerCodeCheck(client, user(), { code: "MESA2026" }, "f")).json();
  assertEquals(expired, {
    ok: false,
    code: "expired",
    error: "This code has expired",
    message: { en: "This code has expired", es: "Este código ya expiró" },
  });
  const missing = await (await answerPartnerCodeCheck(client, user(), { code: "OTHER1" }, "f")).json();
  assertEquals(missing.code, "not_found");
  assertEquals(missing.message.en, "This code doesn't exist");
  assertEquals(missing.message.es, "Este código no existe");
});

Deno.test("the reply: a malformed string is answered without a lookup or a slot; a bad body is 400", async () => {
  const { client, ops, rpcs } = fakeAdmin({});
  const res = await answerPartnerCodeCheck(client, user(), { code: "x y" }, "f");
  assertEquals((await res.json()).code, "not_found");
  assertEquals([ops.length, rpcs.length], [0, 0]);
  assertEquals((await answerPartnerCodeCheck(client, user(), {}, "f")).status, 400);
  assertEquals((await answerPartnerCodeCheck(client, user(), { code: "MESA2026", place_id: "nope" }, "f")).status, 400);
});

Deno.test("auth: after the limit the answer is 429, nothing is looked up, and one log line names the account", async () => {
  const { client, ops } = fakeAdmin({
    table: db([codeRow()]),
    rpc: () => ({ data: { ok: false, code: "limit", max: 10, retry_at: "2026-12-05T13:00:00+00:00" } }),
  });
  const lines: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => lines.push(a.join(" "));
  try {
    const res = await answerPartnerCodeCheck(client, user(), { code: "MESA2026" }, "consumer-partner-code-check");
    assertEquals(res.status, 429);
    const body = await res.json();
    assertEquals(body.code, "limit");
    assertEquals(body.retry_at, "2026-12-05T13:00:00+00:00");
    assert(body.message.en && body.message.es);
  } finally {
    console.warn = warn;
  }
  assertEquals(ops.length, 0, "a refused check never reads a code");
  assertEquals(lines.length, 1);
  assert(lines[0].includes(PAYER), lines[0]);
});

Deno.test("auth: a limit that cannot be asked refuses with 500, never checks unlimited", async () => {
  const { client, ops } = fakeAdmin({ table: db([codeRow()]), rpc: () => ({ error: { message: "down" } }) });
  const res = await answerPartnerCodeCheck(client, user(), { code: "MESA2026" }, "f");
  assertEquals(res.status, 500);
  assertEquals(ops.length, 0);
});

Deno.test("each check asks the limit for its own slot; a refused slot answers 429 (the race itself is limit_take's)", async () => {
  // limit_take serialises per (key, subject) in the database (MESITA-5708);
  // here the door asks once per check and obeys each answer.
  let left = 1;
  const { client, rpcs } = fakeAdmin({
    table: db([codeRow({ expires_at: "2099-01-01T00:00:00Z" })]),
    rpc: () => (left-- > 0 ? { data: { ok: true, code: "ok" } } : { data: { ok: false, code: "limit", retry_at: null } }),
  });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const statuses = (await Promise.all([1, 2].map(() => answerPartnerCodeCheck(client, user(), { code: "MESA2026" }, "f")))).map((r) => r.status).sort();
    assertEquals(statuses, [200, 429]);
  } finally {
    console.warn = warn;
  }
  assertEquals(rpcs.length, 2);
});

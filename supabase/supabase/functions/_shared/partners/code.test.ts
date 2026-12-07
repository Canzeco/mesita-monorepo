// The partner-code check's promises (MESITA-5716): any case reads as the
// stored code; unknown, malformed and deactivated codes do not exist; a code
// past its expiry has expired; a partner never gets their own discount; the
// limit refuses with 429 and names the account; and nothing about the
// partner leaves the server. MESITA-5894: characters are checked before
// upper-casing; the check answers the server's charge for each list amount
// the screen shows; a probe reads only the flag; off, the check is 404; a
// start refuses a code sent while codes are off.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import {
  answerPartnerCodeCheck,
  checkPartnerCode,
  listAmountsOf,
  startCodeRefusal,
  discountedLines,
  partnerAnswerFields,
  partnerCodeForStart,
  partnerDiscountCents,
  partnerPrice,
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

/** A database holding these codes and these place owners, partner codes on. */
function db(codes: Row[], owners: Array<{ place_id: string; consumer_id: string; expires_at?: string }> = []) {
  return (op: FakeOp): FakeResult => {
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: true } } };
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

Deno.test("input in any case loses its spaces and dashes and is converted; a malformed string is no code", () => {
  assertEquals(normalizePartnerCode("mesa2026"), "MESA2026");
  assertEquals(normalizePartnerCode("  Mesa2026 "), "MESA2026");
  assertEquals(normalizePartnerCode("abc"), null);
  // A code is shown grouped (BCDF-GH23); typed back with a space or a dash it is the same code (MESITA-6280).
  assertEquals(normalizePartnerCode("MESA 2026"), "MESA2026");
  assertEquals(normalizePartnerCode("MESA-2026"), "MESA2026");
  assertEquals(normalizePartnerCode("MESA_2026"), null);
  assertEquals(normalizePartnerCode("A".repeat(16)), null);
  assertEquals(normalizePartnerCode(42), null);
  // Characters are checked before upper-casing: "ß" would become "SS".
  assertEquals("straße".toUpperCase(), "STRASSE");
  assertEquals(normalizePartnerCode("straße"), null);
  assertEquals(normalizePartnerCode("ﬁesta26"), null, "a ligature is not two letters");
  assertEquals(normalizePartnerCode("MÉXICO26"), null);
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
  for (const typed of ["NOPE2026", "ab", "MESA_2026", "offbypato", "LEFTPROG"]) {
    const { client, ops } = fakeAdmin({ table: db(codes) });
    assertEquals(await checkPartnerCode(client, { code: typed, payerId: PAYER }, NOW), { status: "not_found" }, typed);
    if (typed === "ab" || typed === "MESA_2026") assertEquals(ops.length, 0, "a malformed string is not looked up");
  }
});

Deno.test("a code past expires_at has expired", async () => {
  const { client } = fakeAdmin({ table: db([codeRow({ expires_at: "2026-12-05T11:59:59Z" })]), rpc: () => ({ data: false }) });
  assertEquals(await checkPartnerCode(client, { code: "MESA2026", payerId: PAYER }, NOW), { status: "expired" });
  const atExpiry = fakeAdmin({ table: db([codeRow({ expires_at: "2026-12-05T12:00:00Z" })]), rpc: () => ({ data: false }) });
  assertEquals(await checkPartnerCode(atExpiry.client, { code: "MESA2026", payerId: PAYER }, NOW), { status: "expired" });
});

Deno.test("MESITA-5784, MESITA-5934: a code less than the 25h grace past its date works only when partner_code_renews says it renews", async () => {
  const past = (iso: string, renews: unknown) => {
    const fake = fakeAdmin({ table: db([codeRow({ expires_at: iso })]), rpc: () => ({ data: renews }) });
    return { fake, run: () => checkPartnerCode(fake.client, { code: "MESA2026", payerId: PAYER }, NOW) };
  };
  const renews = past("2026-12-05T01:00:00Z", true);
  assertEquals(await renews.run(), { status: "ok", code: "MESA2026", discountPercent: 10 });
  assertEquals(renews.fake.rpcs, [{ name: "partner_code_renews", args: { p_code: "MESA2026" } }]);

  for (const answer of [false, null, { ok: true }]) {
    assertEquals(await past("2026-12-05T01:00:00Z", answer).run(), { status: "expired" }, JSON.stringify(answer));
  }

  // A full day past (a late run) still asks: the grace is 25 hours.
  assertEquals(await past("2026-12-04T12:00:00Z", true).run(), { status: "ok", code: "MESA2026", discountPercent: 10 });

  // 25 hours or more past: expired without asking.
  const old = past("2026-12-04T11:00:00Z", true);
  assertEquals(await old.run(), { status: "expired" });
  assertEquals(old.fake.rpcs, []);

  // A failed read is never read as live.
  const down = fakeAdmin({ table: db([codeRow({ expires_at: "2026-12-05T01:00:00Z" })]), rpc: () => ({ error: { message: "down" } }) });
  let threw = false;
  try {
    await checkPartnerCode(down.client, { code: "MESA2026", payerId: PAYER }, NOW);
  } catch {
    threw = true;
  }
  assert(threw, "a failed rule read throws");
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
  const { client, rpcs } = fakeAdmin({ table: db([codeRow({ expires_at: "2099-01-01T00:00:00Z" })]), rpc: () => ({ data: { ok: true } }) });
  const res = await answerPartnerCodeCheck(client, user(), { code: "mesa2026" }, "consumer-partner-code-check");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body, { ok: true, code: "ok", partner_code: "MESA2026", discount_percent: 10, prices: [] });
  assert(!JSON.stringify(body).includes(PARTNER_ACCOUNT));
  assertEquals(rpcs, [{ name: "limit_take", args: { p_key: "partner_code_checks_per_session", p_subject: PAYER } }]);
});

Deno.test("the reply: refusals carry the word and both sentences", async () => {
  const { client } = fakeAdmin({ table: db([codeRow({ expires_at: "2020-01-01T00:00:00Z" })]), rpc: () => ({ data: { ok: true } }) });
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
  const { client, ops, rpcs } = fakeAdmin({ table: db([]) });
  const res = await answerPartnerCodeCheck(client, user(), { code: "x y" }, "f");
  assertEquals((await res.json()).code, "not_found");
  assertEquals([ops.filter((o) => o.table !== "app_config").length, rpcs.length], [0, 0]);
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
  assertEquals(ops.filter((o) => o.table !== "app_config").length, 0, "a refused check never reads a code");
  assertEquals(lines.length, 1);
  assert(lines[0].includes(PAYER), lines[0]);
});

Deno.test("auth: a limit that cannot be asked refuses with 500, never checks unlimited", async () => {
  const { client, ops } = fakeAdmin({ table: db([codeRow()]), rpc: () => ({ error: { message: "down" } }) });
  const res = await answerPartnerCodeCheck(client, user(), { code: "MESA2026" }, "f");
  assertEquals(res.status, 500);
  assertEquals(ops.filter((o) => o.table !== "app_config").length, 0);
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

// ── The discount at a start (MESITA-5752) ──────────────────────────────────

Deno.test("money: 10% off rounded half up in minor units: 99900 → 89910, 1000 → 900, 49315 → 44383", () => {
  assertEquals(partnerPrice(99900, "MESA2026"), { partner_code: "MESA2026", list_cents: 99900, discount_cents: 9990, charge_cents: 89910 });
  assertEquals(partnerPrice(1000, "MESA2026").charge_cents, 900);
  assertEquals(partnerPrice(1_000_000, "MESA2026").charge_cents, 900_000, "MX$10,000 costs MX$9,000");
  // The upgrade quote: 4931.5 rounds half up to 4932.
  assertEquals(partnerDiscountCents(49315), 4932);
  assertEquals(partnerPrice(49315, "MESA2026").charge_cents, 44383);
  assertEquals(partnerDiscountCents(5), 1, "0.5 rounds up");
  assertEquals(partnerDiscountCents(4), 0, "0.4 rounds down");
});

Deno.test("money: no code is no discount, the list is the charge", () => {
  assertEquals(partnerPrice(10900, null), { partner_code: null, list_cents: 10900, discount_cents: 0, charge_cents: 10900 });
});

Deno.test("money: the discount spread over a payment's lines adds up to the discounted total, to the cent", () => {
  for (const [place, plan] of [[1000, 9900], [1000, 99900], [100, 9900], [55, 9900], [1000, 0], [1, 49315]]) {
    const list = place + plan;
    const price = partnerPrice(list, "MESA2026");
    const lines = discountedLines([place, plan], price.discount_cents);
    assertEquals(lines[0] + lines[1], price.charge_cents, `${place}+${plan}`);
    assert(lines[0] <= place && lines[1] <= plan && lines.every((l) => l >= 0), `${place}+${plan}`);
  }
  assertEquals(discountedLines([1000, 9900], 1090), [900, 8910]);
});

function startDb(codes: Row[], opts: { flag: boolean }, owners: Array<{ place_id: string; consumer_id: string }> = []) {
  const inner = db(codes, owners);
  return (op: FakeOp): FakeResult => {
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: opts.flag } } };
    return inner(op);
  };
}

Deno.test("start: no code sent reads nothing; flag off reads no code and the start refuses partner_codes_off", async () => {
  for (const raw of [undefined, null, "", "   "]) {
    const { client, ops } = fakeAdmin({ table: startDb([codeRow()], { flag: true }) });
    assertEquals(await partnerCodeForStart(client, { raw, payerId: PAYER }, NOW), { status: "none" });
    assertEquals(ops.length, 0, "no read without a code");
  }
  const { client, ops } = fakeAdmin({ table: startDb([codeRow()], { flag: false }) });
  assertEquals(await partnerCodeForStart(client, { raw: "MESA2026", payerId: PAYER }, NOW), { status: "not_available" });
  assert(ops.every((o) => o.table !== "partner_codes"), "the flag off never reads a code");
  assertEquals(partnerAnswerFields({ status: "not_available" }, { list_cents: 0, discount_cents: 0 }), {});
  const off = startCodeRefusal({ status: "not_available" });
  assertEquals(off?.code, "partner_codes_off");
  assert((off?.message as { en: string; es: string }).en && (off?.message as { en: string; es: string }).es);
  assertEquals(startCodeRefusal({ status: "none" }), null);
  assertEquals(startCodeRefusal({ status: "ok", code: "MESA2026" }), null);
  assertEquals(startCodeRefusal({ status: "expired" })?.code, "expired");
});

// ── The price on the screen is the server's (MESITA-5894) ──────────────────

Deno.test("money: the check answers each list amount's charge with the start's own rounding", async () => {
  const { client } = fakeAdmin({ table: db([codeRow({ expires_at: "2099-01-01T00:00:00Z" })]), rpc: () => ({ data: { ok: true } }) });
  const amounts = [10900, 99900, 49315, 100];
  const body = await (await answerPartnerCodeCheck(client, user(), { code: "mesa2026", list_cents: amounts }, "f")).json();
  assertEquals(body.prices, amounts.map((list) => ({ list_cents: list, charge_cents: partnerPrice(list, "MESA2026").charge_cents })));
  assertEquals(body.prices.map((p: { charge_cents: number }) => p.charge_cents), [9810, 89910, 44383, 90]);
  for (const bad of [[0], [-5], [1.5], ["100"], Array(9).fill(100), "100"]) {
    const res = await answerPartnerCodeCheck(client, user(), { code: "MESA2026", list_cents: bad }, "f");
    assertEquals(res.status, 400, JSON.stringify(bad));
  }
  assertEquals(listAmountsOf([100, 100, 200]), [100, 200]);
});

Deno.test("a probe reads only the flag: no slot, no lookup; off, the check is 404 not_available before anything", async () => {
  const on = fakeAdmin({ table: db([codeRow()]) });
  const probe = await answerPartnerCodeCheck(on.client, user(), { probe: true }, "f");
  assertEquals([probe.status, await probe.json()], [200, { ok: true, on: true }]);
  assertEquals(on.ops.map((o) => o.table), ["app_config"]);
  assertEquals(on.rpcs, []);

  const off = fakeAdmin({ table: startDb([codeRow()], { flag: false }) });
  for (const body of [{ probe: true }, { code: "MESA2026" }]) {
    const res = await answerPartnerCodeCheck(off.client, user(), body, "f");
    assertEquals([res.status, (await res.json()).code], [404, "not_available"]);
  }
  assertEquals(off.ops.map((o) => o.table), ["app_config", "app_config"]);
  assertEquals(off.rpcs, []);
});

Deno.test("start: a code is checked again on the server: ok, not_found, expired, deactivated, own code, the place's owner", async () => {
  const check = (rows: Row[], raw: unknown, payerId = PAYER, placeId: string | null = null, owners: Array<{ place_id: string; consumer_id: string }> = []) =>
    partnerCodeForStart(fakeAdmin({ table: startDb(rows, { flag: true }, owners) }).client, { raw, payerId, placeId }, NOW);
  assertEquals(await check([codeRow()], "mesa2026"), { status: "ok", code: "MESA2026" });
  assertEquals(await check([codeRow()], "NOPE2026"), { status: "not_found" });
  assertEquals(await check([codeRow()], 42), { status: "not_found" });
  assertEquals(await check([codeRow({ expires_at: "2026-12-01T00:00:00Z" })], "MESA2026"), { status: "expired" });
  assertEquals(await check([codeRow({ deactivated_at: "2026-12-02T00:00:00Z" })], "MESA2026"), { status: "not_found" });
  assertEquals(await check([codeRow()], "MESA2026", PARTNER_ACCOUNT), { status: "own_code" });
  assertEquals(await check([codeRow()], "MESA2026", PAYER, PLACE, [{ place_id: PLACE, consumer_id: PARTNER_ACCOUNT }]), { status: "own_code" });
});

Deno.test("the discount reaches only what a place pays Mesita: the three starts call it, no voucher path does", async () => {
  const root = new URL("../../", import.meta.url);
  const callers: string[] = [];
  const walk = async (dir: URL, rel: string) => {
    for await (const e of Deno.readDir(dir)) {
      const path = `${rel}${e.name}`;
      if (e.isDirectory) await walk(new URL(`${e.name}/`, dir), `${path}/`);
      else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && path !== "_shared/partners/code.ts") {
        const text = await Deno.readTextFile(new URL(e.name, dir));
        if (/partnerCodeForStart\(|partnerPrice\(/.test(text)) callers.push(path);
      }
    }
  };
  await walk(root, "");
  assertEquals(callers.sort(), [
    "_shared/places/place-create-checkout.ts",
    "_shared/places/place-create-payment.ts",
    "_shared/premier/refill-checkout.ts",
  ]);
  for (const f of ["consumer-voucher-buy/index.ts", "_shared/wallet/vouchers.ts"]) {
    const text = await Deno.readTextFile(new URL(f, root));
    assert(!/partner_code|partnerCode/.test(text), `${f} takes no partner code`);
  }
});

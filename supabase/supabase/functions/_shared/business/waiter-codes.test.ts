// MESITA-5767: who may list and save a place's waiter codes (auth), that a
// code is shown once and never again, and that rename, disable, re-enable
// and new digits do to waiter_code_check what the owner expects. The table's
// own rules are pgTAP place_waiter_codes; this fake keeps the two that
// matter here: one active row per place and hash, and `gone` off the place,
// and the cap of 50 active codes the RPC counts under its lock (MESITA-5897).

import { assert, assertEquals, assertMatch, assertNotEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import {
  drawWaiterCode,
  readSaveInput,
  saveWaiterCode,
  WAITER_CODES_MAX,
  waiterCodeHash,
  waiterCodesListDoor,
  waiterCodeSaveDoor,
} from "./waiter-codes.ts";

const KEY = "service-role-key-for-tests";
const PLACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const OWNER = { id: "33333333-3333-4333-8333-333333333333", email: "owner@example.com", emailLower: "owner@example.com" } as unknown as AuthedUser;
const EDITOR = { id: "44444444-4444-4444-8444-444444444444", email: "ed@example.com", emailLower: "ed@example.com" } as unknown as AuthedUser;
const STRANGER = { id: "55555555-5555-4555-8555-555555555555", email: "x@example.com", emailLower: "x@example.com" } as unknown as AuthedUser;

type Row = { id: string; place_id: string; name: string; code_hash: string; disabled_at: string | null; created_by: string | null; created_at: string };
type Bill = { id: string; place_id: string; waiter_code_id: string | null; created_at: string };

type Db = { codes: Row[]; bills: Bill[]; members: { place_id: string; consumer_id: string; role: string }[]; seq: number; calls: string[] };

function db(): Db {
  return {
    codes: [],
    bills: [],
    members: [
      { place_id: PLACE, consumer_id: OWNER.id, role: "owner" },
      { place_id: PLACE, consumer_id: EDITOR.id, role: "editor" },
    ],
    seq: 0,
    calls: [],
  };
}

type Op = [string, unknown[]];

/** The supabase-js chains waiter-codes.ts and place-access.ts run. */
function fake(d: Db): SupabaseClient {
  const run = (table: string, cols: string, opts: { head?: boolean } | undefined, ops: Op[]) => {
    const eq = (k: string) => ops.find((o) => o[0] === "eq" && o[1][0] === k)?.[1][1];
    const isNull = (k: string) => ops.some((o) => o[0] === "is" && o[1][0] === k && o[1][1] === null);
    const single = ops.some((o) => o[0] === "maybeSingle");
    if (table === "super_admins") return { data: null, error: null };
    if (table === "place_members") {
      const m = d.members.find((r) => r.place_id === eq("place_id") && r.consumer_id === eq("consumer_id"));
      return {
        data: m ? { id: "m", place_id: m.place_id, consumer_id: m.consumer_id, method: "invite", role: m.role, verified_at: "", expires_at: "infinity", revoked_at: null } : null,
        error: null,
      };
    }
    if (table === "place_waiter_codes") {
      let rows = d.codes.filter((r) => (eq("place_id") === undefined || r.place_id === eq("place_id")) && (eq("id") === undefined || r.id === eq("id")));
      if (isNull("disabled_at")) rows = rows.filter((r) => r.disabled_at === null);
      if (opts?.head) return { count: rows.length, data: null, error: null };
      rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
      // The columns asked for, and no others: the list must not see code_hash.
      const pick = (r: Row) => Object.fromEntries(cols.split(",").map((c) => c.trim()).map((c) => [c, (r as Record<string, unknown>)[c]]));
      return single ? { data: rows[0] ? pick(rows[0]) : null, error: null } : { data: rows.map(pick), error: null };
    }
    throw new Error(`unexpected table ${table}`);
  };
  const chain = (table: string) => {
    d.calls.push(table);
    let cols = "*";
    let opts: { head?: boolean } | undefined;
    const ops: Op[] = [];
    const b: Record<string, unknown> = {
      select(c: string, o?: { head?: boolean }) {
        cols = c;
        opts = o;
        return b;
      },
      then(res: (v: unknown) => unknown, rej: (e: unknown) => unknown) {
        return Promise.resolve().then(() => run(table, cols, opts, ops)).then(res, rej);
      },
    };
    for (const m of ["eq", "is", "order", "limit", "gte", "maybeSingle"]) {
      b[m] = (...args: unknown[]) => {
        ops.push([m, args]);
        return b;
      };
    }
    return b;
  };
  return {
    from: chain,
    rpc(name: string, a: Record<string, unknown>) {
      d.calls.push(name);
      if (name === "waiter_code_bills") return Promise.resolve().then(() => ({ data: rpcBills(d, a), error: null }));
      assertEquals(name, "waiter_code_save");
      return Promise.resolve().then(() => ({ data: rpcSave(d, a), error: null }));
    },
  } as unknown as SupabaseClient;
}

/** waiter_code_bills over the fake table: {code id: bills since}, absent when none. */
function rpcBills(d: Db, a: Record<string, unknown>) {
  const out: Record<string, number> = {};
  for (const b of d.bills) {
    if (b.place_id !== a.p_place_id || !b.waiter_code_id || !(a.p_ids as string[]).includes(b.waiter_code_id)) continue;
    if (b.created_at < (a.p_since as string)) continue;
    out[b.waiter_code_id] = (out[b.waiter_code_id] ?? 0) + 1;
  }
  return out;
}

/** waiter_code_save over the fake table. */
function rpcSave(d: Db, a: Record<string, unknown>) {
  const taken = (hash: string, except?: string) =>
    d.codes.some((r) => r.place_id === a.p_place_id && r.code_hash === hash && r.disabled_at === null && r.id !== except);
  const active = () => d.codes.filter((r) => r.place_id === a.p_place_id && r.disabled_at === null).length;
  const cur = a.p_id === null ? null : d.codes.find((x) => x.id === a.p_id && x.place_id === a.p_place_id);
  const adds = a.p_id === null ? a.p_disabled !== true : !!cur && cur.disabled_at !== null && a.p_disabled === false;
  if (adds && active() >= WAITER_CODES_MAX) return { ok: false, code: "too_many", max: WAITER_CODES_MAX };
  if (a.p_id === null) {
    if (taken(a.p_code_hash as string)) return { ok: false, code: "code_taken" };
    const r: Row = {
      id: `00000000-0000-4000-8000-${String(++d.seq).padStart(12, "0")}`,
      place_id: a.p_place_id as string,
      name: a.p_name as string,
      code_hash: a.p_code_hash as string,
      disabled_at: a.p_disabled ? "now" : null,
      created_by: a.p_by as string,
      created_at: new Date(Date.UTC(2026, 11, 5, 0, d.seq)).toISOString(),
    };
    d.codes.push(r);
    return { ok: true, outcome: "created", id: r.id, name: r.name, disabled: r.disabled_at !== null };
  }
  const r = d.codes.find((x) => x.id === a.p_id && x.place_id === a.p_place_id);
  if (!r) return { ok: false, code: "gone" };
  const next = {
    name: (a.p_name as string | null) ?? r.name,
    code_hash: (a.p_code_hash as string | null) ?? r.code_hash,
    disabled_at: a.p_disabled === null ? r.disabled_at : a.p_disabled ? (r.disabled_at ?? "now") : null,
  };
  if (next.disabled_at === null && taken(next.code_hash, r.id)) return { ok: false, code: "code_taken" };
  Object.assign(r, next);
  return { ok: true, outcome: "saved", id: r.id, name: r.name, disabled: r.disabled_at !== null };
}

/** waiter_code_check's match: the active code of the place with these digits. */
async function check(d: Db, place: string, digits: string): Promise<string | null> {
  const h = await waiterCodeHash(KEY, place, digits);
  return d.codes.find((r) => r.place_id === place && r.code_hash === h && r.disabled_at === null)?.name ?? null;
}

const body = async (r: Response) => ({ status: r.status, body: await r.json() });
const draws = (...xs: string[]) => () => xs.shift() ?? "9999";

Deno.test("a code is 4 uniform digits", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const c = drawWaiterCode();
    assertMatch(c, /^\d{4}$/);
    seen.add(c[0]);
  }
  assertEquals(seen.size, 10);
});

Deno.test("the hash is keyed and bound to the place", async () => {
  const a = await waiterCodeHash(KEY, PLACE, "1234");
  assertMatch(a, /^[0-9a-f]{64}$/);
  assertEquals(a, await waiterCodeHash(KEY, PLACE, "1234"));
  assertEquals(a, await waiterCodeHash(KEY, PLACE.toUpperCase(), "1234"));
  assertNotEquals(a, await waiterCodeHash(KEY, OTHER, "1234"));
  assertNotEquals(a, await waiterCodeHash("another-key", PLACE, "1234"));
});

Deno.test("auth: a manager creates a code and gets it once; the list shows the name and no code", async () => {
  const d = db();
  const made = await body(await waiterCodeSaveDoor(fake(d), KEY, OWNER, { place_id: PLACE, name: "  Ana " }));
  assertEquals(made.status, 200);
  assertEquals(made.body.outcome, "created");
  assertEquals(made.body.waiter_code.name, "Ana");
  assertMatch(made.body.digits, /^\d{4}$/);
  assertEquals(d.codes[0].created_by, OWNER.id);
  assertEquals(await check(d, PLACE, made.body.digits), "Ana");

  for (const who of [OWNER, EDITOR]) {
    const listed = await waiterCodesListDoor(fake(d), who, { place_id: PLACE });
    const text = await listed.text();
    assertEquals(listed.status, 200);
    const codes = JSON.parse(text).codes;
    assertEquals(codes.map((c: { name: string }) => c.name), ["Ana"]);
    assertEquals(Object.keys(codes[0]).sort(), ["bills_30d", "created_at", "disabled", "id", "name"]);
    assert(!text.includes(made.body.digits), "the list never carries the code");
    assert(!text.includes(d.codes[0].code_hash), "nor its hash");
  }
});

Deno.test("auth: an editor is refused on save with 403; a stranger is refused on both doors", async () => {
  const d = db();
  const ed = await body(await waiterCodeSaveDoor(fake(d), KEY, EDITOR, { place_id: PLACE, name: "Ana" }));
  assertEquals([ed.status, ed.body.code], [403, "owner_only"]);
  const s1 = await waiterCodeSaveDoor(fake(d), KEY, STRANGER, { place_id: PLACE, name: "Ana" });
  const s2 = await waiterCodesListDoor(fake(d), STRANGER, { place_id: PLACE });
  assertEquals([s1.status, s2.status], [404, 404]);
  const other = await waiterCodeSaveDoor(fake(d), KEY, OWNER, { place_id: OTHER, name: "Ana" });
  assertEquals(other.status, 404, "running one place opens no other");
  assertEquals(d.codes.length, 0, "no refusal wrote a code");
});

Deno.test("rename keeps the code; disable stops it; re-enable restores it unless its digits were taken", async () => {
  const d = db();
  const admin = fake(d);
  const ana = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Ana", disabled: null, newCode: false }, draws("1111"));
  assert(ana.ok);
  const id = ana.code.id;

  const renamed = await body(await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, name: "Ana María" }));
  assertEquals(renamed.body.waiter_code.name, "Ana María");
  assertEquals(renamed.body.digits, undefined, "a rename shows no code");
  assertEquals(await check(d, PLACE, "1111"), "Ana María");

  const off = await body(await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, disabled: true }));
  assertEquals(off.body.waiter_code.disabled, true);
  assertEquals(await check(d, PLACE, "1111"), null);

  const on = await body(await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, disabled: false }));
  assertEquals(on.body.waiter_code.disabled, false);
  assertEquals(await check(d, PLACE, "1111"), "Ana María");

  await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, disabled: true });
  const beto = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Beto", disabled: null, newCode: false }, draws("1111"));
  assert(beto.ok, "a disabled code freed its digits");
  const back = await body(await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, disabled: false }));
  assertEquals([back.status, back.body.code], [409, "code_taken"]);
  assertEquals(await check(d, PLACE, "1111"), "Beto");
});

Deno.test("auth: new_code replaces the digits and the old ones stop working", async () => {
  const d = db();
  const admin = fake(d);
  const ana = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Ana", disabled: null, newCode: false }, draws("1111"));
  assert(ana.ok);
  const fresh = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: ana.code.id, name: null, disabled: null, newCode: true }, draws("2222"));
  assert(fresh.ok);
  assertEquals(fresh.digits, "2222");
  assertEquals(await check(d, PLACE, "1111"), null);
  assertEquals(await check(d, PLACE, "2222"), "Ana");
  assertEquals(d.codes.length, 1, "same row, same name");
});

Deno.test("digits an active code holds are drawn again, also when two creates race", async () => {
  const d = db();
  const admin = fake(d);
  await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Ana", disabled: null, newCode: false }, draws("1111"));
  const beto = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Beto", disabled: null, newCode: false }, draws("1111", "1111", "3333"));
  assert(beto.ok);
  assertEquals(beto.digits, "3333");

  const shared = draws("4444", "4444", "5555");
  const [c, e] = await Promise.all([
    saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Carla", disabled: null, newCode: false }, shared),
    saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Eva", disabled: null, newCode: false }, shared),
  ]);
  assert(c.ok && e.ok);
  assertEquals(new Set([c.digits, e.digits]), new Set(["4444", "5555"]));
  assertEquals(await check(d, PLACE, "4444") !== null && await check(d, PLACE, "5555") !== null, true);
});

Deno.test("a place holds at most 50 active codes; re-enabling counts too", async () => {
  const d = db();
  const admin = fake(d);
  let n = 0;
  const next = () => String(n++).padStart(4, "0");
  for (let i = 0; i < WAITER_CODES_MAX; i++) {
    assert((await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: `W${i}`, disabled: null, newCode: false }, next)).ok);
  }
  const over = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "One more", disabled: null, newCode: false }, next);
  assertEquals(over.ok ? "" : over.code, "too_many");
  const first = d.codes[0].id;
  assert((await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: first, name: null, disabled: true, newCode: false }, next)).ok);
  assert((await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "One more", disabled: null, newCode: false }, next)).ok);
  const back = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: first, name: null, disabled: false, newCode: false }, next);
  assertEquals(back.ok ? "" : back.code, "too_many");
});

Deno.test("the list counts each code's bills of the last 30 days", async () => {
  const d = db();
  const admin = fake(d);
  const ana = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Ana", disabled: null, newCode: false }, draws("1111"));
  assert(ana.ok);
  const now = Date.now();
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  d.bills.push(
    { id: "b1", place_id: PLACE, waiter_code_id: ana.code.id, created_at: at(1) },
    { id: "b2", place_id: PLACE, waiter_code_id: ana.code.id, created_at: at(29) },
    { id: "b3", place_id: PLACE, waiter_code_id: ana.code.id, created_at: at(31) },
    { id: "b4", place_id: PLACE, waiter_code_id: null, created_at: at(1) },
  );
  const listed = await body(await waiterCodesListDoor(admin, OWNER, { place_id: PLACE }));
  assertEquals(listed.body.codes[0].bills_30d, 2);
});

Deno.test("no log line, refusal or later response carries the code", async () => {
  const d = db();
  const logged: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => logged.push(a.map(String).join(" "));
  try {
    const admin = fake(d);
    const made = await body(await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, name: "Ana" }));
    const digits = made.body.digits as string;
    const id = made.body.waiter_code.id as string;
    const later = [
      await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, name: "Ana B" }),
      await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id, disabled: true }),
      await waiterCodeSaveDoor(admin, KEY, EDITOR, { place_id: PLACE, id, disabled: false }),
      await waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, id: OTHER, disabled: false }),
      await waiterCodesListDoor(admin, OWNER, { place_id: PLACE }),
    ];
    for (const r of later) assert(!(await r.text()).includes(digits));
    assert(logged.length >= 3);
    for (const line of logged) {
      assert(!line.includes(digits), line);
      assert(!line.includes(d.codes[0].code_hash), line);
    }
  } finally {
    console.log = log;
  }
});

Deno.test("a missing key answers 500 and creates nothing", async () => {
  const d = db();
  const r = await body(await waiterCodeSaveDoor(fake(d), "", OWNER, { place_id: PLACE, name: "Ana" }));
  assertEquals(r.status, 500);
  assertEquals(d.codes.length, 0);
});

Deno.test("the list reads every code's bills in one request, however many codes", async () => {
  const d = db();
  const admin = fake(d);
  let n = 0;
  const next = () => String(n++).padStart(4, "0");
  for (let i = 0; i < 30; i++) {
    const made = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: `W${i}`, disabled: null, newCode: false }, next);
    assert(made.ok);
    if (i % 3 === 0) d.bills.push({ id: `b${i}`, place_id: PLACE, waiter_code_id: made.code.id, created_at: new Date().toISOString() });
  }
  d.calls = [];
  const listed = await body(await waiterCodesListDoor(admin, OWNER, { place_id: PLACE }));
  assertEquals(listed.body.codes.length, 30);
  assertEquals(listed.body.codes.filter((c: { bills_30d: number }) => c.bills_30d === 1).length, 10);
  assertEquals(d.calls.filter((c) => c === "waiter_code_bills").length, 1, "one count for all codes");
  assertEquals(d.calls.filter((c) => c === "place_waiter_codes").length, 1, "one read of the codes");
  const few = d.calls.length;

  d.calls = [];
  await waiterCodesListDoor(admin, OWNER, { place_id: PLACE });
  assertEquals(d.calls.length, few, "the same requests on every call");
});

Deno.test("when every draw is taken the caller is told to try again (500), not to issue a new code", async () => {
  const d = db();
  const admin = fake(d);
  assert((await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Ana", disabled: null, newCode: false }, draws("1111"))).ok);
  const always = () => "1111";
  const made = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: "Beto", disabled: null, newCode: false }, always);
  assertEquals(made.ok ? [] : [made.status, made.code], [500, "draws_exhausted"]);
  const ana = d.codes[0].id;
  d.codes.push({ ...d.codes[0], id: "00000000-0000-4000-8000-0000000000ff", name: "Caro", code_hash: await waiterCodeHash(KEY, PLACE, "2222") });
  const fresh = await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: ana, name: null, disabled: null, newCode: true }, () => "2222");
  assertEquals(fresh.ok ? [] : [fresh.status, fresh.code], [500, "draws_exhausted"]);
  assertEquals(d.codes.length, 2, "nothing was created");
});

Deno.test("two creates at 49 active codes: one is made, the other is refused too_many", async () => {
  const d = db();
  const admin = fake(d);
  let n = 0;
  const next = () => String(n++).padStart(4, "0");
  for (let i = 0; i < WAITER_CODES_MAX - 1; i++) {
    assert((await saveWaiterCode(admin, KEY, PLACE, OWNER.id, { id: null, name: `W${i}`, disabled: null, newCode: false }, next)).ok);
  }
  const both = await Promise.all(["X", "Y"].map((name) => waiterCodeSaveDoor(admin, KEY, OWNER, { place_id: PLACE, name }).then(body)));
  assertEquals(both.map((b) => b.status).sort(), [200, 409]);
  assertEquals(both.find((b) => b.status === 409)?.body.code, "too_many");
  assertEquals(d.codes.filter((r) => r.disabled_at === null).length, WAITER_CODES_MAX);
});

Deno.test("the body is read strictly", () => {
  const code = (b: Record<string, unknown>) => {
    const r = readSaveInput(b);
    return r instanceof Response ? r.status : "ok";
  };
  assertEquals(code({ name: "Ana" }), "ok");
  assertEquals(code({}), 400);
  assertEquals(code({ name: "   " }), 400);
  assertEquals(code({ name: "x".repeat(41) }), 400);
  assertEquals(code({ name: "🙂".repeat(40) }), "ok", "a name is counted in characters, not UTF-16 units");
  assertEquals(code({ id: "nope", name: "Ana" }), 400);
  assertEquals(code({ id: PLACE }), 400);
  assertEquals(code({ id: PLACE, disabled: "yes" }), 400);
  assertEquals(code({ id: PLACE, new_code: true }), "ok");
});

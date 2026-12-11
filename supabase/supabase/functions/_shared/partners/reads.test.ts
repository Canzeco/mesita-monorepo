// A partner's code and money (MESITA-5743, MESITA-6280): a guest who taps
// Generate joins the program and gets a drawn code (8 symbols, no vowels,
// no look-alikes) expiring 12 months out; a drawn code someone holds is
// drawn again, and CREATE_TRIES taken draws answer busy; a second create
// while a code is live answers has_active_code and two creates at the same
// instant leave one code; a typed code loses its spaces and dashes; the two
// lists return only the caller's rows, each amount with its currency; and
// with the flag off every function answers not_available and reads nothing.
// MESITA-5894: "straße" is refused before upper-casing; a 23P01 with no live
// code on re-read answers try_again, never has_active_code with no code; the
// payouts read makes no Stripe call and the login link is made only on the tap.
//
// The database is a fake that keeps Postgres's promises: partner_codes.code
// unique for ever (23505), one live code per partner (23P01), and a partner
// needs a consumers row (23503).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import {
  CREATE_TRIES,
  chosenPartnerCode,
  createPartnerCode,
  generatePartnerCode,
  normalizePartnerCode,
  PARTNER_CODE_ALPHABET,
  PARTNER_CODE_BYTE_BOUND,
  PARTNER_CODE_LENGTH,
  partnerCodeExpiry,
} from "./code.ts";
import { answerPartnerGet } from "./connect.ts";
import { boughtOf, foldPurchases, foldTransfers, listPartnerPayouts, listPartnerPurchases, partnerCodeView } from "./reads.ts";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const ANA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const P_ANA = "aaaaaaaa-0000-4000-8000-000000000001";
const P_BEN = "aaaaaaaa-0000-4000-8000-000000000002";
const PLACE = "bbbbbbbb-0000-4000-8000-000000000001";
const PLACE2 = "bbbbbbbb-0000-4000-8000-000000000002";

const user = (id: string) => ({ id, email: null, emailLower: null, phone: null, raw: {} }) as unknown as AuthedUser;

type Partner = { id: string; consumer_id: string; stripe_account_id: string | null; stripe_livemode: boolean; payouts_ready: boolean; deactivated_at: string | null };
type Code = { code: string; partner_id: string; created_at: string; expires_at: string; deactivated_at: string | null };
type Commission = {
  id: string;
  partner_id: string;
  code: string;
  purchase_kind: "place_create" | "premier";
  purchase_id: string;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  livemode: boolean;
  status: string;
  created_at: string;
  stripe_transfer_id: string | null;
  transferred_at: string | null;
  reversed_at: string | null;
};

const partner = (id: string, consumer: string, over: Partial<Partner> = {}): Partner => ({
  id,
  consumer_id: consumer,
  stripe_account_id: null,
  stripe_livemode: false,
  payouts_ready: false,
  deactivated_at: null,
  ...over,
});

/** The tables as Postgres keeps them. */
function db(
  opts: { flag?: boolean; partners?: Partner[]; codes?: Code[]; commissions?: Commission[]; clockAhead?: boolean; renews?: string[] } = {},
) {
  const partners = opts.partners ?? [];
  const codes = opts.codes ?? [];
  const commissions = opts.commissions ?? [];
  // STRANGER has no consumers row.
  const profiles = [ANA, BEN];
  const premier = [
    { id: "pp-new", place_id: PLACE, tier: 1, kind: "new" },
    { id: "pp-upgrade", place_id: PLACE, tier: 2, kind: "upgrade" },
    { id: "pp-renew", place_id: PLACE2, tier: 2, kind: "renew" },
  ];
  const creations = [{ id: "pc-1", place_id: null, name: "Café Luna", plan_tier: 1 }];
  const places = [{ id: PLACE, name: "Mesa Uno" }, { id: PLACE2, name: "Taquería Dos" }];
  const live = (c: Code, at: number) => !c.deactivated_at && Date.parse(c.expires_at) > at;

  const table = (op: FakeOp): FakeResult => {
    const f = op.filters;
    if (op.table === "app_config") return { data: { feature_flags: { genesis_partners: opts.flag ?? true } } };
    if (op.table === "partners" && op.kind === "upsert") {
      const row = op.payload as { consumer_id: string };
      if (!profiles.includes(row.consumer_id)) return { error: { code: "23503", message: "violates foreign key constraint" } };
      if (!partners.some((p) => p.consumer_id === row.consumer_id)) partners.push(partner(`p-new-${partners.length}`, row.consumer_id));
      return { data: null };
    }
    if (op.table === "partners") return { data: partners.find((p) => p.consumer_id === f.consumer_id) ?? null };
    if (op.table === "partner_codes" && op.kind === "insert") {
      const row = op.payload as { partner_id: string; code: string; expires_at: string };
      if (codes.some((c) => c.code === row.code)) return { error: { code: "23505", message: "duplicate key value violates unique constraint" } };
      // clockAhead: the database's clock still sees the last code live.
      if (codes.some((c) => c.partner_id === row.partner_id && live(c, opts.clockAhead ? NOW - 5_000 : NOW))) {
        return { error: { code: "23P01", message: "conflicting key value violates exclusion constraint" } };
      }
      const made = { ...row, created_at: new Date(NOW).toISOString(), deactivated_at: null };
      codes.push(made);
      return { data: made };
    }
    if (op.table === "partner_codes") {
      if ("code" in f) return { data: codes.find((c) => c.code === f.code) ? { id: "x" } : null };
      return { data: codes.filter((c) => c.partner_id === f.partner_id) };
    }
    if (op.table === "partner_commissions") {
      return { data: commissions.filter((c) => c.partner_id === f.partner_id && c.livemode === f.livemode) };
    }
    const ids = (f["id:in"] ?? []) as string[];
    if (op.table === "premier_refill_purchases") return { data: premier.filter((r) => ids.includes(r.id)) };
    if (op.table === "place_creation_payments") return { data: creations.filter((r) => ids.includes(r.id)) };
    if (op.table === "places") return { data: places.filter((r) => ids.includes(r.id)) };
    return { data: null };
  };
  const rpc = (name: string, args: Record<string, unknown>): FakeResult =>
    name === "partner_code_renews"
      ? { data: (opts.renews ?? []).includes(args.p_code as string) }
      : { data: { ok: true } };
  return { codes, partners, fake: fakeAdmin({ table, rpc }) };
}

const commission = (over: Partial<Commission>): Commission => ({
  id: "c-?",
  partner_id: P_ANA,
  code: "MESA2026",
  purchase_kind: "premier",
  purchase_id: "pp-new",
  amount_paid_cents: 89_10,
  commission_cents: 26_73,
  currency: "usd",
  livemode: false,
  status: "pending",
  created_at: "2026-11-01T00:00:00Z",
  stripe_transfer_id: null,
  transferred_at: null,
  reversed_at: null,
  ...over,
});

// ── The code ───────────────────────────────────────────────────────────────

/** A generator that draws `words` in order, then repeats the last. */
const gen = (...words: string[]) => {
  let i = 0;
  return () => words[Math.min(i++, words.length - 1)];
};
const inserts = (fake: { ops: FakeOp[] }) => fake.ops.filter((o) => o.table === "partner_codes" && o.kind === "insert").length;

Deno.test("typed code: spaces, dashes of every kind and zero-width marks drop, then upper-cased; ASCII letters and digits, 3 to 15", () => {
  assertEquals(normalizePartnerCode(" mesa2026 "), "MESA2026");
  assertEquals(normalizePartnerCode("BCDF-GH23"), "BCDFGH23");
  assertEquals(normalizePartnerCode("bcdf–gh23"), "BCDFGH23"); // iOS turns "-" into an en dash
  assertEquals(normalizePartnerCode("BCDF GH23"), "BCDFGH23");
  assertEquals(normalizePartnerCode("BCDF​GH23"), "BCDFGH23");
  assertEquals(normalizePartnerCode("A".repeat(15)), "A".repeat(15));
  assertEquals(normalizePartnerCode("pat"), "PAT");
  // Characters before upper-casing: "straße".toUpperCase() is "STRASSE".
  for (const bad of ["straße", "CAFÉ2026", "ab", "A".repeat(16), "MESA_2026", 42, null]) {
    assertEquals(normalizePartnerCode(bad), null, String(bad));
  }
});

Deno.test("generator: six letters of the 20 consonants, bytes at or past 240 dropped so each letter is equally likely", () => {
  assertEquals(PARTNER_CODE_ALPHABET.length, 20);
  assertEquals(PARTNER_CODE_BYTE_BOUND, 240);
  assert(/^[A-Z]+$/.test(PARTNER_CODE_ALPHABET) && !/[AEIOUL]/.test(PARTNER_CODE_ALPHABET), "letters only, no vowels, no L");
  const fixed = () => new Uint8Array([240, 255, 0, 1, 2, 3, 19, 0, 0, 0, 0, 0]);
  assertEquals(generatePartnerCode(fixed), "BCDFZB");
  const shape = new RegExp(`^[${PARTNER_CODE_ALPHABET}]{${PARTNER_CODE_LENGTH}}$`);
  for (let i = 0; i < 200; i++) assert(shape.test(generatePartnerCode()));
  // Every generated code reads back through the typed-code path unchanged.
  const c = generatePartnerCode();
  assertEquals(normalizePartnerCode(`${c.slice(0, 3)}-${c.slice(3).toLowerCase()}`), c);
  assertEquals(chosenPartnerCode(c), c, "a drawn code has a chosen code's shape");
});

Deno.test("chosen code: 3 to 6 ASCII letters, separators dropped, stored in capitals", () => {
  assertEquals(chosenPartnerCode("pato"), "PATO");
  assertEquals(chosenPartnerCode(" Pa-to "), "PATO");
  assertEquals(chosenPartnerCode("abc"), "ABC");
  assertEquals(chosenPartnerCode("abcdef"), "ABCDEF");
  for (const bad of ["ab", "abcdefg", "pato1", "pató", "pa_to", "", 42, null]) {
    assertEquals(chosenPartnerCode(bad), null, String(bad));
  }
});

Deno.test("expiry: 12 calendar months from now", () => {
  assertEquals(partnerCodeExpiry(NOW), "2027-12-05T12:00:00.000Z");
});

// ── Create ─────────────────────────────────────────────────────────────────

Deno.test("create: a guest who never joined becomes a partner and gets the code they typed, in capitals, expiring 12 months out, no Stripe needed", async () => {
  const { codes, partners, fake } = db({ partners: [] });
  const res = await createPartnerCode(fake.client, user(ANA), { code: "pato" }, NOW);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(partners.map((p) => [p.consumer_id, p.stripe_account_id]), [[ANA, null]]);
  assertEquals(codes.map((c) => [c.code, c.partner_id]), [["PATO", partners[0].id]]);
  assertEquals(body.partner_code.code, "PATO");
  assertEquals([body.partner_code.status, body.partner_code.expires_at], ["active", "2027-12-05T12:00:00.000Z"]);
});

Deno.test("create: a typed code that is not 3 to 6 letters answers 400 bad_code and writes nothing", async () => {
  const { codes, partners, fake } = db({ partners: [] });
  for (const bad of ["ab", "pato12", "ELEGIDOS", "pató"]) {
    const res = await createPartnerCode(fake.client, user(ANA), { code: bad }, NOW);
    assertEquals(res.status, 400, bad);
    assertEquals((await res.json()).code, "bad_code");
  }
  assertEquals([codes.length, partners.length], [0, 0]);
});

Deno.test("create: a typed code someone holds or ever held answers 409 code_taken, whatever its case, and is never drawn around", async () => {
  const held: Code = { code: "PATO", partner_id: P_BEN, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA), partner(P_BEN, BEN)], codes: [held] });
  const res = await createPartnerCode(fake.client, user(ANA), { code: "Pato" }, NOW);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "code_taken");
  assertEquals(codes.length, 1);
  assertEquals(inserts(fake), 1);
});

Deno.test("create: check answers whether a typed code is free and writes nothing", async () => {
  const held: Code = { code: "PATO", partner_id: P_BEN, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const { codes, partners, fake } = db({ partners: [partner(P_BEN, BEN)], codes: [held] });
  const taken = await createPartnerCode(fake.client, user(ANA), { code: "pato", check: true }, NOW);
  assertEquals(await taken.json(), { ok: true, code: "PATO", available: false });
  const free = await createPartnerCode(fake.client, user(ANA), { code: "luna", check: true }, NOW);
  assertEquals(await free.json(), { ok: true, code: "LUNA", available: true });
  const bad = await createPartnerCode(fake.client, user(ANA), { code: "lu", check: true }, NOW);
  assertEquals(bad.status, 400);
  assertEquals([codes.length, partners.length, inserts(fake)], [1, 1, 0]);
});

Deno.test("create: a drawn code someone holds or ever held is drawn again", async () => {
  const held: Code = { code: "TKNB2345", partner_id: P_BEN, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA), partner(P_BEN, BEN)], codes: [held] });
  const res = await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("TKNB2345", "FRSH2345"));
  assertEquals(res.status, 200);
  assertEquals((await res.json()).partner_code.code, "FRSH2345");
  assertEquals(codes.map((c) => c.code), ["TKNB2345", "FRSH2345"]);
  assertEquals(inserts(fake), 2);
});

Deno.test("create: CREATE_TRIES taken draws answer 503 busy and write nothing", async () => {
  const held: Code = { code: "TKNB2345", partner_id: P_BEN, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA), partner(P_BEN, BEN)], codes: [held] });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const res = await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("TKNB2345"));
    assertEquals(res.status, 503);
    const body = await res.json();
    assertEquals(body.code, "busy");
    assert(body.message.en && body.message.es);
  } finally {
    console.warn = warn;
  }
  assertEquals(inserts(fake), CREATE_TRIES);
  assertEquals(codes.length, 1);
});

Deno.test("create: a 23P01 whose re-read finds no live code (the database's clock still has the last one) answers try_again once, never retried, never a code-less has_active_code", async () => {
  const ending: Code = { code: "VIEJO2025", partner_id: P_ANA, created_at: "2025-12-05T12:00:00Z", expires_at: "2026-12-05T11:59:58Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA)], codes: [ending], clockAhead: true });
  const res = await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("NVBC2345"));
  assertEquals(res.status, 409);
  const body = await res.json();
  assertEquals(body.code, "try_again");
  assert(body.message.en && body.message.es);
  assert(!("partner_code" in body));
  assertEquals(codes.length, 1);
  assertEquals(inserts(fake), 1);
});

Deno.test("create: a second create while a code is live answers has_active_code with the live code", async () => {
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA)] });
  assertEquals((await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("MESA2026"))).status, 200);
  const again = await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("OTRA2026"));
  assertEquals(again.status, 409);
  const body = await again.json();
  assertEquals(body.code, "has_active_code");
  assertEquals(body.partner_code.code, "MESA2026");
  assertEquals(codes.length, 1);
});

Deno.test("create: two creates at the same instant leave one code (the database is the last word)", async () => {
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA)] });
  const [a, b] = await Promise.all([
    createPartnerCode(fake.client, user(ANA), {}, NOW, gen("MESA2026")),
    createPartnerCode(fake.client, user(ANA), {}, NOW, gen("OTRA2026")),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  assertEquals((await (a.status === 409 ? a : b).json()).code, "has_active_code");
  assertEquals(codes.length, 1);

  // Two partners drawing the same code at once: the loser draws again.
  const two = db({ partners: [partner(P_ANA, ANA), partner(P_BEN, BEN)] });
  const [x, y] = await Promise.all([
    createPartnerCode(two.fake.client, user(ANA), {}, NOW, gen("MESA2026")),
    createPartnerCode(two.fake.client, user(BEN), {}, NOW, gen("MESA2026", "OTRA2026")),
  ]);
  assertEquals([x.status, y.status], [200, 200]);
  assertEquals(two.codes.map((c) => c.code).sort(), ["MESA2026", "OTRA2026"]);
});

Deno.test("create: an expired or deactivated code makes room for a new one", async () => {
  const old: Code = { code: "VIEJO2025", partner_id: P_ANA, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const { fake } = db({ partners: [partner(P_ANA, ANA)], codes: [old] });
  assertEquals((await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("NVBC2345"))).status, 200);
});

Deno.test("create: a guest with no Mesita profile yet answers no_profile; one who left answers partner_deactivated; neither writes a code", async () => {
  const none = db({ partners: [] });
  const r1 = await createPartnerCode(none.fake.client, user(STRANGER), {}, NOW, gen("MESA2026"));
  assertEquals([r1.status, (await r1.json()).code], [409, "no_profile"]);
  assertEquals([none.partners, none.codes], [[], []]);
  const gone = db({ partners: [partner(P_ANA, ANA, { deactivated_at: "2026-11-01T00:00:00Z" })] });
  const r2 = await createPartnerCode(gone.fake.client, user(ANA), {}, NOW, gen("MESA2026"));
  assertEquals([r2.status, (await r2.json()).code], [409, "partner_deactivated"]);
  assertEquals(gone.codes, []);
});

// ── The code a partner reads ───────────────────────────────────────────────

Deno.test("get: the live code with its expiry, else the last one with why it ended", async () => {
  const expired: Code = { code: "VIEJO2025", partner_id: P_ANA, created_at: "2025-01-01T00:00:00Z", expires_at: "2026-01-01T00:00:00Z", deactivated_at: null };
  const off: Code = { code: "APAGADO", partner_id: P_ANA, created_at: "2026-02-01T00:00:00Z", expires_at: "2027-02-01T00:00:00Z", deactivated_at: "2026-03-01T00:00:00Z" };
  assertEquals(partnerCodeView([], NOW), null);
  assertEquals(partnerCodeView([expired], NOW)?.status, "expired");
  assertEquals(partnerCodeView([expired], NOW)?.ended_at, "2026-01-01T00:00:00Z");
  assertEquals(partnerCodeView([expired, off], NOW), {
    code: "APAGADO",
    status: "deactivated",
    created_at: off.created_at,
    expires_at: off.expires_at,
    ended_at: "2026-03-01T00:00:00Z",
  });

  const { fake } = db({ partners: [partner(P_ANA, ANA)], codes: [expired, off] });
  const deps = { admin: fake.client, stripe: null, livemode: false };
  assertEquals((await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("MESA2026"))).status, 200);
  const body = await (await answerPartnerGet(deps, user(ANA), NOW)).json();
  assertEquals(body.partner_code.code, "MESA2026");
  assertEquals(body.partner_code.status, "active");
  assertEquals(body.partner_code.expires_at, "2027-12-05T12:00:00.000Z");
});

// ── The two lists ──────────────────────────────────────────────────────────

const COMMISSIONS: Commission[] = [
  commission({ id: "c-1", purchase_kind: "place_create", purchase_id: "pc-1", amount_paid_cents: 1_00_00, commission_cents: 30_00, created_at: "2026-10-01T00:00:00Z" }),
  commission({ id: "c-2", purchase_id: "pp-new", created_at: "2026-11-01T00:00:00Z", status: "transferred", stripe_transfer_id: "tr_1", transferred_at: "2026-11-02T00:00:00Z" }),
  commission({ id: "c-3", purchase_id: "pp-upgrade", created_at: "2026-11-15T00:00:00Z", currency: "mxn", status: "reversed", stripe_transfer_id: "tr_2", transferred_at: "2026-11-16T00:00:00Z", reversed_at: "2026-11-20T00:00:00Z" }),
  commission({ id: "c-4", purchase_id: "pp-renew", created_at: "2026-11-20T00:00:00Z" }),
  commission({ id: "c-live", purchase_id: "pp-new", livemode: true, created_at: "2026-11-30T00:00:00Z" }),
  commission({ id: "c-ben", partner_id: P_BEN, code: "BEN2026", purchase_id: "pp-new", created_at: "2026-11-25T00:00:00Z", stripe_transfer_id: "tr_ben", status: "transferred" }),
];

Deno.test("purchases: only the caller's rows in this Stripe mode, newest first, each with what was bought and its currency", async () => {
  const { fake } = db({ partners: [partner(P_ANA, ANA), partner(P_BEN, BEN)], commissions: COMMISSIONS });
  const res = await listPartnerPurchases({ admin: fake.client, stripe: null, livemode: false }, user(ANA));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.test_mode, true);
  assertEquals(body.purchases.map((p: { id: string }) => p.id), ["c-4", "c-3", "c-2", "c-1"]);
  assertEquals(
    body.purchases.map((p: Record<string, unknown>) => [p.bought, p.plan, p.place_name, p.currency]),
    [
      ["renewal", "max", "Taquería Dos", "usd"],
      ["upgrade", "max", "Mesa Uno", "mxn"],
      ["pro", "pro", "Mesa Uno", "usd"],
      ["place_create", "pro", "Café Luna", "usd"],
    ],
  );
  assertEquals(body.purchases[3].amount_paid_cents, 1_00_00);
  assertEquals(body.purchases[3].commission_cents, 30_00);
  // Every commission read named the caller's partner, never another.
  const reads = fake.ops.filter((o) => o.table === "partner_commissions");
  assert(reads.length > 0 && reads.every((o) => o.filters.partner_id === P_ANA));
  // No payer and no owner data leave.
  assert(!JSON.stringify(body).includes("consumer"));
});

Deno.test("payouts: only the caller's transfers, newest first; the read makes no Stripe call, the tap makes the login link", async () => {
  const { fake } = db({
    partners: [partner(P_ANA, ANA, { stripe_account_id: "acct_ana", payouts_ready: true }), partner(P_BEN, BEN)],
    commissions: COMMISSIONS,
  });
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({ url: "https://connect.stripe.com/express/abc" });
  };
  const res = await listPartnerPayouts({ admin: fake.client, stripe, livemode: false }, user(ANA));
  const body = await res.json();
  assertEquals(body.transfers.map((t: { transfer_id: string }) => t.transfer_id), ["tr_2", "tr_1"]);
  assertEquals(body.transfers.map((t: Record<string, unknown>) => [t.amount_cents, t.currency, t.status]), [[26_73, "mxn", "reversed"], [26_73, "usd", "transferred"]]);
  assertEquals([body.dashboard, body.dashboard_url], [true, null]);
  assertEquals(calls, [], "a read makes no Stripe POST");

  const tap = await (await listPartnerPayouts({ admin: fake.client, stripe, livemode: false }, user(ANA), { dashboard_link: true })).json();
  assertEquals(tap.dashboard_url, "https://connect.stripe.com/express/abc");
  assertEquals(calls, ["POST accounts/acct_ana/login_links"]);

  // Stripe refusing the link still answers the list.
  const broken: StripeCall = () => Promise.reject(new Error("not onboarded"));
  const r2 = await (await listPartnerPayouts({ admin: fake.client, stripe: broken, livemode: false }, user(ANA), { dashboard_link: true })).json();
  assertEquals([r2.ok, r2.dashboard_url, r2.transfers.length], [true, null, 2]);

  // An account still onboarding, or of the other Stripe mode: no dashboard, and a tap asks Stripe nothing.
  for (const over of [{ payouts_ready: false }, { stripe_livemode: true }]) {
    const other = db({ partners: [partner(P_ANA, ANA, { stripe_account_id: "acct_ana", payouts_ready: true, ...over })] });
    calls.length = 0;
    const r = await (await listPartnerPayouts({ admin: other.fake.client, stripe, livemode: false }, user(ANA), { dashboard_link: true })).json();
    assertEquals([r.dashboard, r.dashboard_url, calls], [false, null, []]);
  }
});

Deno.test("lists: a guest who is not a partner answers not_partner and reads no commission", async () => {
  const { fake } = db({ partners: [partner(P_BEN, BEN)], commissions: COMMISSIONS });
  const deps = { admin: fake.client, stripe: null, livemode: false };
  for (const res of [await listPartnerPurchases(deps, user(STRANGER)), await listPartnerPayouts(deps, user(STRANGER))]) {
    assertEquals([res.status, (await res.json()).code], [403, "not_partner"]);
  }
  assertEquals(fake.ops.filter((o) => o.table === "partner_commissions"), []);
});

Deno.test("what was bought: place creation with or without a plan, Pro, Max, upgrade, renewal", () => {
  const p = (tier: number, kind: string) => ({ id: "x", place_id: null, tier, kind });
  const c = (plan_tier: number) => ({ id: "x", place_id: null, name: null, plan_tier });
  assertEquals(boughtOf({ purchase_kind: "place_create" }, undefined, c(0)), { bought: "place_create", plan: null });
  assertEquals(boughtOf({ purchase_kind: "place_create" }, undefined, c(2)), { bought: "place_create", plan: "max" });
  assertEquals(boughtOf({ purchase_kind: "premier" }, p(1, "new"), undefined), { bought: "pro", plan: "pro" });
  assertEquals(boughtOf({ purchase_kind: "premier" }, p(2, "new"), undefined), { bought: "max", plan: "max" });
  assertEquals(boughtOf({ purchase_kind: "premier" }, p(2, "upgrade"), undefined), { bought: "upgrade", plan: "max" });
  assertEquals(boughtOf({ purchase_kind: "premier" }, p(1, "renew"), undefined), { bought: "renewal", plan: "pro" });
});

// ── Flag off ───────────────────────────────────────────────────────────────

Deno.test("flag off: every function answers 404 not_available, reads nothing and calls no Stripe", async () => {
  const { fake } = db({ flag: false, partners: [partner(P_ANA, ANA, { stripe_account_id: "acct_ana" })], commissions: COMMISSIONS });
  const calls: string[] = [];
  const stripe: StripeCall = (method, path) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({});
  };
  const deps = { admin: fake.client, stripe, livemode: false };
  for (
    const res of [
      await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("MESA2026")),
      await answerPartnerGet(deps, user(ANA), NOW),
      await listPartnerPurchases(deps, user(ANA)),
      await listPartnerPayouts(deps, user(ANA)),
    ]
  ) {
    assertEquals([res.status, (await res.json()).code], [404, "not_available"]);
  }
  assertEquals(fake.ops.filter((o) => o.table !== "app_config"), []);
  assertEquals(calls, []);
});

Deno.test("MESITA-5786: the purchases list shows the commission less what a refund or a dispute took back, and what is still owed; a payout is what the transfer moved", () => {
  const rows = [
    // Half refunded: 13487 of 26973 taken back, reversed.
    { ...commission({ id: "c-half", status: "transferred", stripe_transfer_id: "tr_h" }), commission_cents: 26973, taken_back_cents: 13487, owed_back_cents: 0, recovered_cents: 0, netted_cents: 0 },
    // Disputed, Stripe refused the reversal: all owed, 9000 of it recovered.
    { ...commission({ id: "c-owed", status: "owed_back", stripe_transfer_id: "tr_o" }), commission_cents: 26973, taken_back_cents: 26973, owed_back_cents: 26973, recovered_cents: 9000, netted_cents: 0 },
    // A later commission that paid 17973 of a debt: 12027 was transferred.
    { ...commission({ id: "c-net", status: "transferred", stripe_transfer_id: "tr_n" }), commission_cents: 30000, taken_back_cents: 0, owed_back_cents: 0, recovered_cents: 0, netted_cents: 17973 },
  ];
  const list = foldPurchases(rows as never, new Map(), new Map(), new Map());
  assertEquals(
    list.map((p) => [p.id, p.commission_cents, p.taken_back_cents, p.owed_back_cents, p.netted_cents, p.status]),
    [
      ["c-half", 13486, 13487, 0, 0, "transferred"],
      ["c-owed", 0, 26973, 17973, 0, "owed_back"],
      ["c-net", 30000, 0, 0, 17973, "transferred"],
    ],
  );
  const payouts = foldTransfers(rows as never);
  assertEquals(payouts.find((t) => t.id === "c-net")!.amount_cents, 12027);
});

// ── Renewal at the edge (MESITA-5934) ──────────────────────────────────────

Deno.test("MESITA-5934: a code in its grace that renews reads active with the roll's date, and its partner cannot make a second code", async () => {
  const ending: Code = { code: "RENUEVA", partner_id: P_ANA, created_at: "2025-12-05T01:00:00Z", expires_at: "2026-12-05T01:00:00Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA)], codes: [ending], renews: ["RENUEVA"] });

  const get = await (await answerPartnerGet({ admin: fake.client, stripe: null, livemode: false }, user(ANA), NOW)).json();
  assertEquals(get.partner_code, {
    code: "RENUEVA",
    status: "active",
    created_at: "2025-12-05T01:00:00Z",
    expires_at: "2027-12-05T01:00:00.000Z",
    ended_at: null,
  });

  const res = await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("NUEVO2026"));
  assertEquals(res.status, 409);
  const body = await res.json();
  assertEquals(body.code, "has_active_code");
  assertEquals(body.partner_code.code, "RENUEVA");
  assertEquals(codes.map((c) => c.code), ["RENUEVA"], "no second code: the renewal is kept");
});

Deno.test("MESITA-5934: a code in its grace that does not renew reads expired and makes room for a new one", async () => {
  const ending: Code = { code: "SEACABA", partner_id: P_ANA, created_at: "2025-12-05T01:00:00Z", expires_at: "2026-12-05T01:00:00Z", deactivated_at: null };
  const { codes, fake } = db({ partners: [partner(P_ANA, ANA)], codes: [ending] });
  const get = await (await answerPartnerGet({ admin: fake.client, stripe: null, livemode: false }, user(ANA), NOW)).json();
  assertEquals([get.partner_code.status, get.partner_code.ended_at], ["expired", "2026-12-05T01:00:00Z"]);
  assertEquals((await createPartnerCode(fake.client, user(ANA), {}, NOW, gen("NUEVO2026"))).status, 200);
  assertEquals(codes.length, 2);
});

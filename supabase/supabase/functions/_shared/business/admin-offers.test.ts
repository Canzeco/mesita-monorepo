// MESITA-5557 — Mesita's offers override: the body, the stamp, the write and
// what the switches mean once stored (the voucher offer, the buy door, the
// bill-open gate). A stateful fake stands in for place_settings.

import { assertEquals } from "jsr:@std/assert@1";
import { adminOffersStamp, adminOffersView, isPlaceClosedError, parseAdminOffers, setAdminOffers } from "./admin-offers.ts";
import { type AccountRow, type PaymentSettings, settingsFromRow } from "./payments.ts";
import { buyRefusal, offerFrom } from "../wallet/vouchers.ts";
import { payBillOff } from "../bills/pay-bill.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "00000000-0000-4000-8000-0000000a5557";
const OTHER = "00000000-0000-4000-8000-0000000b5557";
const PATO = "00000000-0000-4000-8000-0000000c5557";
const ANA = "00000000-0000-4000-8000-0000000d5557";
const T1 = "2026-12-05T10:00:00.000Z";
const T2 = "2026-12-05T11:00:00.000Z";

/** The owner's row: every voucher and Cash Payments on. */
const OWNER_ROW = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: true,
  cash_payments: true,
  voucher_welcome: true,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
};

const ACCOUNT: AccountRow = {
  place_id: PLACE,
  stripe_account_id: "acct_place",
  livemode: false,
  account_country: "MX",
  charges_enabled: true,
  details_submitted: true,
  payouts_enabled: true,
  requirements_due: [],
  disabled_reason: null,
};

/** places (one row) and place_settings (rows by place), as PostgREST answers
 *  the chains admin-offers.ts and payBillOff use. */
function db(rows: Record<string, Record<string, unknown>> = { [PLACE]: { ...OWNER_ROW } }, places: string[] = [PLACE], closed: string[] = []) {
  const events: unknown[] = [];
  const fake = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      const id = op.filters.place_id as string | undefined;
      if (op.table === "places") {
        const pid = op.filters.id as string;
        return { data: places.includes(pid) ? { id: pid, closed_at: closed.includes(pid) ? T1 : null } : null };
      }
      if (op.table === "admin_operator_events") {
        events.push(op.payload);
        return { data: null };
      }
      if (op.table !== "place_settings") return { data: null };
      if (op.kind === "update") {
        if (!id || !rows[id]) return { data: [] };
        rows[id] = { ...rows[id], ...(op.payload as Record<string, unknown>) };
        return { data: [{ place_id: id }] };
      }
      if (op.kind === "insert") {
        const p = op.payload as Record<string, unknown>;
        rows[p.place_id as string] = { ...p };
        return { data: null };
      }
      return { data: id && rows[id] ? rows[id] : null };
    },
  });
  return { ...fake, rows, events };
}

const settingsOf = (row: Record<string, unknown> | undefined): PaymentSettings => settingsFromRow(row ?? null);
const offerOf = (row: Record<string, unknown> | undefined) =>
  offerFrom({ settings: settingsOf(row), account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null, welcomeUsed: false });

Deno.test("the body: a place, at least one switch, booleans only, a note at most 500, and a note whenever something is switched off", () => {
  assertEquals(parseAdminOffers({ place_id: PLACE, vouchers_off: true, note: " Closed for good " }), { placeId: PLACE, vouchersOff: true, note: "Closed for good" });
  assertEquals(parseAdminOffers({ place_id: PLACE, pay_off: false }), { placeId: PLACE, payOff: false, note: null });
  assertEquals(parseAdminOffers({ place_id: PLACE, vouchers_off: false, pay_off: true, note: "x" }), { placeId: PLACE, vouchersOff: false, payOff: true, note: "x" });
  const code = (b: Record<string, unknown>) => (parseAdminOffers(b) as { code?: string }).code;
  assertEquals(code({ vouchers_off: true, note: "x" }), "bad_request");
  assertEquals(code({ place_id: "nope", vouchers_off: true, note: "x" }), "bad_request");
  assertEquals(code({ place_id: PLACE }), "bad_request");
  assertEquals(code({ place_id: PLACE, vouchers_off: "true", note: "x" }), "bad_request");
  assertEquals(code({ place_id: PLACE, pay_off: 1, note: "x" }), "bad_request");
  assertEquals(code({ place_id: PLACE, pay_off: false, note: 5 }), "bad_request");
  assertEquals(code({ place_id: PLACE, pay_off: false, note: "n".repeat(501) }), "bad_request");
  assertEquals(code({ place_id: PLACE, pay_off: false, note: "n".repeat(500) }), undefined);
  // Off needs the reason; a blank note is no note. Clearing needs none.
  assertEquals(code({ place_id: PLACE, vouchers_off: true }), "note_required");
  assertEquals(code({ place_id: PLACE, pay_off: true, note: "   " }), "note_required");
  assertEquals(code({ place_id: PLACE, vouchers_off: false, pay_off: true }), "note_required");
});

Deno.test("the stamp: only the switches sent, never an owner's column, always who, when and the note", () => {
  assertEquals(adminOffersStamp({ placeId: PLACE, vouchersOff: true, note: "why" }, PATO, T1), {
    admin_vouchers_off: true,
    admin_offers_by: PATO,
    admin_offers_at: T1,
    admin_offers_note: "why",
  });
  assertEquals(Object.keys(adminOffersStamp({ placeId: PLACE, payOff: false, note: null }, PATO, T1)).sort(), ["admin_offers_at", "admin_offers_by", "admin_offers_note", "admin_pay_off"]);
  assertEquals(adminOffersView(PLACE, null), { place_id: PLACE, admin_vouchers_off: false, admin_pay_off: false, by: null, at: null, note: null });
});

Deno.test("vouchers switched off by Mesita: the four vouchers read not on sale and a buy is refused, whatever the owner's switches say", async () => {
  const d = db();
  assertEquals(offerOf(d.rows[PLACE]).sell.length, 4);
  const res = await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, note: "Chargebacks" }, "admin-place-offers-set", T1);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, place_id: PLACE, admin_vouchers_off: true, admin_pay_off: false, by: PATO, at: T1, note: "Chargebacks" });
  // The owner's switches are exactly as they were.
  for (const [k, v] of Object.entries(OWNER_ROW)) assertEquals(d.rows[PLACE][k], v, k);
  const offer = offerOf(d.rows[PLACE]);
  assertEquals(offer.sell, []);
  assertEquals(offer.vouchers_on_sale, false);
  assertEquals(offer.mesita_pay, false);
  assertEquals(offer.preview_voucher, null);
  assertEquals(offer.unavailable, { voucher_welcome: "off", voucher_200: "off", voucher_1000: "off", voucher_5000: "off" });
  for (const k of ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const) {
    assertEquals(buyRefusal(offer, k, ACCOUNT)?.code, "not_available", k);
  }
  // Pay Bill is another switch: a bill still opens.
  assertEquals(await payBillOff(d.client, PLACE), false);
  // The write is in the operator ledger, with the note.
  assertEquals(d.events.length, 1);
  assertEquals((d.events[0] as { actor_user_id: string; detail: Record<string, unknown> }).actor_user_id, PATO);
  assertEquals((d.events[0] as { detail: Record<string, unknown> }).detail, { action: "offers_override", admin_vouchers_off: true, note: "Chargebacks" });
});

Deno.test("clearing a switch returns the place to the owner's own settings, and stamps the clearing", async () => {
  const d = db();
  const before = offerOf(d.rows[PLACE]);
  await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, pay_off: true, note: "Closing" }, "admin-place-offers-set", T1);
  assertEquals(offerOf(d.rows[PLACE]).sell, []);
  assertEquals(await payBillOff(d.client, PLACE), true);
  const res = await setAdminOffers(d.client, { id: ANA }, { place_id: PLACE, vouchers_off: false, pay_off: false }, "admin-place-offers-set", T2);
  assertEquals(await res.json(), { ok: true, place_id: PLACE, admin_vouchers_off: false, admin_pay_off: false, by: ANA, at: T2, note: null });
  assertEquals(offerOf(d.rows[PLACE]), before);
  assertEquals(await payBillOff(d.client, PLACE), false);
  // An owner who had Small off still has it off after the clearing.
  const small = db({ [PLACE]: { ...OWNER_ROW, voucher_200: false } });
  await setAdminOffers(small.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, note: "x" }, "admin-place-offers-set", T1);
  await setAdminOffers(small.client, { id: PATO }, { place_id: PLACE, vouchers_off: false }, "admin-place-offers-set", T2);
  assertEquals(offerOf(small.rows[PLACE]).sell, ["voucher_welcome", "voucher_1000", "voucher_5000"]);
});

Deno.test("Pay Bill switched off by Mesita: the bill-open gate refuses at that place alone; a failed read opens nothing", async () => {
  const d = db({ [PLACE]: { ...OWNER_ROW }, [OTHER]: { ...OWNER_ROW } }, [PLACE, OTHER]);
  await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, pay_off: true, note: "Closed" }, "admin-place-offers-set", T1);
  assertEquals(await payBillOff(d.client, PLACE), true);
  assertEquals(await payBillOff(d.client, OTHER), false);
  // The vouchers are another switch.
  assertEquals(offerOf(d.rows[PLACE]).sell.length, 4);
  // No settings row reads not set.
  assertEquals(await payBillOff(db({}).client, PLACE), false);
  // A read that fails throws (the door's 500), never "not off".
  const broken = fakeAdmin({ table: () => ({ error: { message: "boom" } }) });
  let threw = "";
  try {
    await payBillOff(broken.client, PLACE);
  } catch (err) {
    threw = (err as Error).message;
  }
  assertEquals(threw, "place_settings: boom");
});

Deno.test("two admin writes at once, one per switch: both land, neither undoes the other", async () => {
  const d = db();
  const [a, b] = await Promise.all([
    setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, note: "vouchers" }, "admin-place-offers-set", T1),
    setAdminOffers(d.client, { id: ANA }, { place_id: PLACE, pay_off: true, note: "bills" }, "admin-place-offers-set", T2),
  ]);
  assertEquals([a.status, b.status], [200, 200]);
  assertEquals([d.rows[PLACE].admin_vouchers_off, d.rows[PLACE].admin_pay_off], [true, true]);
  // Each write patched its own switch only.
  const patches = d.ops.filter((o) => o.table === "place_settings" && o.kind === "update").map((o) => Object.keys(o.payload as Record<string, unknown>).filter((k) => k.endsWith("_off")));
  assertEquals(patches.sort(), [["admin_pay_off"], ["admin_vouchers_off"]]);
});

Deno.test("refusals write nothing: a bad body 400, an unknown place 404, a failed write 500; a place with no row gets one", async () => {
  const d = db();
  const bad = await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true }, "admin-place-offers-set", T1);
  assertEquals([bad.status, (await bad.json()).code], [400, "note_required"]);
  const gone = await setAdminOffers(d.client, { id: PATO }, { place_id: OTHER, vouchers_off: true, note: "x" }, "admin-place-offers-set", T1);
  assertEquals([gone.status, (await gone.json()).code], [404, "not_found"]);
  assertEquals(d.ops.filter((o) => o.table === "place_settings" && o.kind !== "select").length, 0);
  assertEquals(d.rows[PLACE].admin_vouchers_off, undefined);

  const failing = fakeAdmin({
    table: (op) => op.table === "places" ? { data: { id: PLACE } } : op.kind === "update" ? { error: { message: "check violated" } } : { data: null },
  });
  const failed = await setAdminOffers(failing.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, note: "x" }, "admin-place-offers-set", T1);
  assertEquals(failed.status, 500);

  const bare = db({});
  const made = await setAdminOffers(bare.client, { id: PATO }, { place_id: PLACE, pay_off: true, note: "x" }, "admin-place-offers-set", T1);
  assertEquals(made.status, 200);
  assertEquals(bare.rows[PLACE], { place_id: PLACE, admin_pay_off: true, admin_offers_by: PATO, admin_offers_at: T1, admin_offers_note: "x" });
});

Deno.test("only Mesita staff: the door proves a super-admin before the body is read or anything is written", async () => {
  const src = await Deno.readTextFile(new URL("../../admin-place-offers-set/index.ts", import.meta.url));
  const guard = src.indexOf("await requireAdminRequest(req)");
  assertEquals(guard > 0 && guard < src.indexOf("readJson<") && guard < src.indexOf("setAdminOffers(ctx.admin"), true);
  assertEquals(src.includes("if (ctx instanceof Response) return ctx;"), true);
});

// MESITA-5906: a closed place stays closed. Turning its sales back on is
// refused before any write, so its bill-open gate keeps refusing.
Deno.test("a closed place: turning vouchers or Pay Bill back on is refused, nothing is written, a bill open stays refused", async () => {
  const d = db({ [PLACE]: { ...OWNER_ROW, admin_vouchers_off: true, admin_pay_off: true, admin_offers_note: "Closed" } }, [PLACE], [PLACE]);
  const before = { ...d.rows[PLACE] };
  const res = await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: false, pay_off: false }, "admin-place-offers-set", T2);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "place_closed");
  assertEquals(d.rows[PLACE], before);
  assertEquals(d.ops.filter((o) => o.table === "place_settings" && o.kind !== "select"), []);
  assertEquals(d.events, []);
  assertEquals(await payBillOff(d.client, PLACE), true);
});

Deno.test("a close that lands between the read and the write: the database guard's refusal reads place_closed, 409", async () => {
  assertEquals(isPlaceClosedError("place_closed: place x is closed; reopen it before switching its sales back on"), true);
  assertEquals(isPlaceClosedError("duplicate key value"), false);
  assertEquals(isPlaceClosedError(null), false);
  const guarded = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "places") return { data: { id: PLACE, closed_at: null } };
      if (op.table === "place_settings" && op.kind === "update") return { error: { message: "place_closed: place is closed" } };
      return { data: null };
    },
  });
  const res = await setAdminOffers(guarded.client, { id: PATO }, { place_id: PLACE, pay_off: false }, "admin-place-offers-set", T2);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "place_closed");
});

Deno.test("clearing one switch while the other stays off keeps the other's reason, who and when", async () => {
  const d = db();
  await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, pay_off: true, note: "Chargebacks" }, "admin-place-offers-set", T1);
  const res = await setAdminOffers(d.client, { id: ANA }, { place_id: PLACE, vouchers_off: false }, "admin-place-offers-set", T2);
  assertEquals(await res.json(), { ok: true, place_id: PLACE, admin_vouchers_off: false, admin_pay_off: true, by: PATO, at: T1, note: "Chargebacks" });
});

// MESITA-5605 — the owner's Pay Bill switch (Business › Offers, Visit
// Checkout): stored in place_settings.cash_payments, written by
// business-payment-set, read by the bill-open gate. Money (a bill opens or
// does not) and live config, so pinned. A stateful fake stands in for
// place_settings.

import { assertEquals } from "jsr:@std/assert@1";
import { PAY_BILL_KEY, plainSwitchRefusal } from "./payment-offers.ts";
import { setPaymentSwitch } from "./payment-switch.ts";
import { setAdminOffers } from "./admin-offers.ts";
import { isPaymentKey, settingsFromRow } from "./payments-settings.ts";
import { billRefusal, payBillOff, payBillOffBy, readPayBillOff } from "../bills/pay-bill-refusals.ts";
import { SEEDED } from "./credit-account-terms.fixtures.ts";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "00000000-0000-4000-8000-0000000a5605";
const OTHER = "00000000-0000-4000-8000-0000000b5605";
const OWNER = "00000000-0000-4000-8000-0000000c5605";
const PATO = "00000000-0000-4000-8000-0000000d5605";

/** A live row as production holds it: Pay Bill on, two vouchers on. */
const ROW = {
  stripe_payments: true,
  pay_cards: false,
  prepayments: true,
  loyalty_cards: false,
  cash_payments: true,
  voucher_200: true,
  voucher_1000: false,
  voucher_5000: false,
};

function db(rows: Record<string, Record<string, unknown>> = { [PLACE]: { ...ROW } }) {
  const fake = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      const id = op.filters.place_id as string | undefined;
      if (op.table === "places") return { data: { id: op.filters.id } };
      // The newest stored credits agreement text (readCurrentTerms).
      if (op.table === "credit_account_terms") return { data: SEEDED };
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
  return { ...fake, rows };
}

const set = (d: ReturnType<typeof db>, key: string, on: boolean, place = PLACE) => {
  if (!isPaymentKey(key)) throw new Error(`not a key: ${key}`);
  return setPaymentSwitch(d.client, { placeId: place, userId: OWNER }, key, on);
};
/** The owner's columns minus the write stamp. */
const owner = (row: Record<string, unknown>) => {
  const { updated_at: _a, updated_by: _b, ...rest } = row;
  return rest;
};

Deno.test("the Pay Bill switch is cash_payments, a key the owner's door takes", () => {
  assertEquals(PAY_BILL_KEY, "cash_payments");
  assertEquals(isPaymentKey(PAY_BILL_KEY), true);
});

Deno.test("who switched Pay Bill off: only Mesita; a stored owner Off, no row and an absent column read on (MESITA-7661)", () => {
  assertEquals(payBillOffBy(null), null);
  assertEquals(payBillOffBy({}), null);
  assertEquals(payBillOffBy({ cash_payments: true, admin_pay_off: false }), null);
  assertEquals(payBillOffBy({ cash_payments: false }), null);
  assertEquals(payBillOffBy({ cash_payments: true, admin_pay_off: true }), "mesita");
  assertEquals(payBillOffBy({ cash_payments: false, admin_pay_off: true }), "mesita");
  // Only the stored booleans count.
  assertEquals(payBillOffBy({ cash_payments: null, admin_pay_off: "yes" }), null);
});

Deno.test("a stored Off closes no bill (MESITA-7661); the write names one key; the vouchers are untouched", async () => {
  const d = db({ [PLACE]: { ...ROW }, [OTHER]: { ...ROW } });
  const before = owner(d.rows[PLACE]);
  assertEquals(await payBillOff(d.client, PLACE), false);

  const off = await set(d, PAY_BILL_KEY, false);
  assertEquals(off.status, 200);
  const offBody = await off.json();
  assertEquals(offBody.settings.cash_payments, false);
  // MESITA-7661: the stored Off closes nothing; only Mesita's switch does.
  assertEquals(await readPayBillOff(d.client, PLACE), null);
  assertEquals(await payBillOff(d.client, OTHER), false);
  assertEquals(billRefusal({ code: "pay_off" }), { status: 409, body: { ok: false, code: "pay_off", error: "Pay Bill is off at this place" } });
  // One key a call: the update names the switch and its stamp, nothing else.
  const writes = d.ops.filter((o) => o.table === "place_settings" && o.kind === "update").map((o) => Object.keys(o.payload as Record<string, unknown>).sort());
  assertEquals(writes, [["cash_payments", "updated_at", "updated_by"]]);
  assertEquals(owner(d.rows[PLACE]), { ...before, cash_payments: false });
  assertEquals(d.rows[PLACE].updated_by, OWNER);

  const on = await set(d, PAY_BILL_KEY, true);
  assertEquals(on.status, 200);
  assertEquals((await on.json()).settings.cash_payments, true);
  assertEquals(await payBillOff(d.client, PLACE), false);
  assertEquals(owner(d.rows[PLACE]), before);
});

Deno.test("a voucher switch never moves Pay Bill", async () => {
  const d = db();
  await set(d, PAY_BILL_KEY, false);
  const r = await set(d, "voucher_200", false);
  assertEquals(r.status, 200);
  assertEquals([d.rows[PLACE].cash_payments, d.rows[PLACE].voucher_200, d.rows[PLACE].voucher_1000], [false, false, false]);
  assertEquals(await payBillOff(d.client, PLACE), false);
});

Deno.test("Mesita's switch is above the owner's: On is refused while it is set, Off is allowed, and clearing returns the owner's own", async () => {
  const s = settingsFromRow({ ...ROW, admin_pay_off: true });
  assertEquals(plainSwitchRefusal(s, PAY_BILL_KEY, true)?.code, "pay_off_by_mesita");
  assertEquals(plainSwitchRefusal(s, PAY_BILL_KEY, false), null);
  assertEquals(plainSwitchRefusal(settingsFromRow(ROW), PAY_BILL_KEY, true), null);
  // The other plain switches are not Mesita's to hold here.
  assertEquals(plainSwitchRefusal(s, "pay_cards", true), null);
  // Accept Stripe Payments Off is still refused while an offer is on.
  assertEquals(plainSwitchRefusal(settingsFromRow(ROW), "stripe_payments", false)?.code, "offers_on");

  const d = db();
  await set(d, PAY_BILL_KEY, false);
  await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, pay_off: true, note: "Closed" }, "admin-place-offers-set");
  const refused = await set(d, PAY_BILL_KEY, true);
  assertEquals([refused.status, (await refused.json()).code], [409, "pay_off_by_mesita"]);
  assertEquals(d.rows[PLACE].cash_payments, false);
  assertEquals(await readPayBillOff(d.client, PLACE), "mesita");
  // Mesita clears its switch: Pay Bill is on again, whatever the owner stored.
  await setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, pay_off: false }, "admin-place-offers-set");
  assertEquals(await readPayBillOff(d.client, PLACE), null);
  assertEquals((await set(d, PAY_BILL_KEY, true)).status, 200);
  assertEquals(await payBillOff(d.client, PLACE), false);
});

Deno.test("at once: the owner's Pay Bill Off, a voucher switch and Mesita's switch all land, each on its own column", async () => {
  const d = db();
  const [a, b, c] = await Promise.all([
    set(d, PAY_BILL_KEY, false),
    set(d, "voucher_200", false),
    setAdminOffers(d.client, { id: PATO }, { place_id: PLACE, vouchers_off: true, note: "x" }, "admin-place-offers-set"),
  ]);
  assertEquals([a.status, b.status, c.status], [200, 200, 200]);
  assertEquals(
    [d.rows[PLACE].cash_payments, d.rows[PLACE].voucher_200, d.rows[PLACE].voucher_1000, d.rows[PLACE].admin_vouchers_off],
    [false, false, false, true],
  );
  // MESITA-7661: the stored Off closes nothing.
  assertEquals(await payBillOff(d.client, PLACE), false);
  // Two owners' taps at once, Off and On: the row holds one of them, and
  // the gate answers from the row, never from either request.
  const e = db();
  await Promise.all([set(e, PAY_BILL_KEY, false), set(e, PAY_BILL_KEY, true)]);
  assertEquals(await payBillOff(e.client, PLACE), false);
});

Deno.test("a failed write changes nothing and answers 500; a failed gate read opens nothing", async () => {
  const failing = fakeAdmin({ table: (op) => (op.kind === "update" ? { error: { message: "boom" } } : { data: { ...ROW } }) });
  const r = await setPaymentSwitch(failing.client, { placeId: PLACE, userId: OWNER }, "cash_payments", false);
  assertEquals([r.status, (await r.json()).code], [500, "internal"]);
  const broken = fakeAdmin({ table: () => ({ error: { message: "boom" } }) });
  let threw = "";
  try {
    await readPayBillOff(broken.client, PLACE);
  } catch (err) {
    threw = (err as Error).message;
  }
  assertEquals(threw, "place_settings: boom");
});

Deno.test("the door asks the gate before pay_bill_open runs", async () => {
  const src = await Deno.readTextFile(new URL("../../service-bill-open/index.ts", import.meta.url));
  const gate = src.indexOf("readPayBillClosed(admin, staff.placeId, livemode)");
  const open = src.indexOf('"pay_bill_open"');
  assertEquals(gate > 0 && open > gate, true);
  assertEquals(src.includes('billRefusal({ code: "pay_off" })'), true);
});

Deno.test("Accept Stripe Payments Off while an offer is on: 409 offers_on and the row is unchanged", async () => {
  const d = db();
  const before = { ...d.rows[PLACE] };
  const r = await set(d, "stripe_payments", false);
  assertEquals([r.status, (await r.json()).code], [409, "offers_on"]);
  assertEquals(d.rows[PLACE], before);
  assertEquals(d.ops.filter((o) => o.table === "place_settings" && o.kind !== "select").length, 0);
});

Deno.test("an offer switch On with no signed agreement or no charging account: 409 and no write", async () => {
  // No contract row, no account row: the agreement is asked first.
  const d = db();
  const r = await set(d, "voucher_5000", true);
  assertEquals(r.status, 409);
  assertEquals(d.ops.filter((o) => o.table === "place_settings" && o.kind !== "select").length, 0);
  assertEquals(d.rows[PLACE].voucher_5000, false);
});

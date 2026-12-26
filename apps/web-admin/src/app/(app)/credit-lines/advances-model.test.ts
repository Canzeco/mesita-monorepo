import { describe, expect, it, vi } from "vitest";

const efInvoke = vi.fn();
vi.mock("@/lib/supabase-ef", () => ({ efInvoke: (...a: unknown[]) => efInvoke(...a) }));

import { recordAdvance, setAdvanceStatus } from "./advances-actions";
import { decideCreditLine, grantCreditLine, listCreditLines } from "./actions";
import { payeeOf, recordRequest, sellingNow, settleRequest, statusRequest, type AdvancesData } from "./advances-model";

const PLACE = "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11";
const ADVANCE = "7a1c2e9e-5d0f-4a39-9d0e-3f1f6a2b4c55";
const PAYEE = "acct_1TestPayee7767";

// Money (MESITA-7725): an advance stores what Mesita paid a place by bank and
// how much credit the place may sell for it. What is stored is what was typed.
describe("recording an advance", () => {
  it("sends exactly the typed amounts in cents and the reference", async () => {
    const built = recordRequest(PLACE, "10,000", "18,500.50", "  SPEI 2027-02-11 0001 ", PAYEE);
    expect(built).toEqual({ ok: true, body: { place_id: PLACE, paid_cents: 1_000_000, face_cents: 1_850_050, paid_reference: "SPEI 2027-02-11 0001", payee_stripe_account_id: PAYEE } });
    if (!built.ok) return;
    efInvoke.mockResolvedValueOnce({ ok: true, status: 200, data: { ok: true } });
    await recordAdvance(built.body);
    expect(efInvoke).toHaveBeenLastCalledWith("admin-special-advance-record", { place_id: PLACE, paid_cents: 1_000_000, face_cents: 1_850_050, paid_reference: "SPEI 2027-02-11 0001", payee_stripe_account_id: PAYEE });
  });

  // MESITA-7767: an advance has one payee, the place's own Stripe account.
  it("sends the place's own Stripe account as the payee, and nothing at all without one", () => {
    expect(payeeOf({ payee_stripe_account_id: PAYEE, payee_stop: null })).toEqual({ ok: true, account: PAYEE });
    for (const place of [null, { payee_stripe_account_id: null, payee_stop: "no_payee_account" }, { payee_stripe_account_id: null, payee_stop: "payee_not_confirmed" }, { payee_stripe_account_id: null, payee_stop: null }]) {
      expect(payeeOf(place).ok).toBe(false);
    }
    for (const none of [null, undefined, ""]) expect(recordRequest(PLACE, "1000", "2000", "REF", none).ok).toBe(false);
  });

  it("makes an empty face twice what was paid, as a number", () => {
    const built = recordRequest(PLACE, "1000.50", " ", "REF 1", PAYEE);
    expect(built.ok && built.body.face_cents).toBe(200_100);
  });

  it("sends nothing for an amount that is not money, a face below what was paid, or no reference", () => {
    expect(recordRequest(PLACE, "", "", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "0", "", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "1e4", "", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "10.999", "", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "1000", "999.99", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "1000", "two thousand", "REF", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "1000", "2000", "  ", PAYEE).ok).toBe(false);
    expect(recordRequest(PLACE, "1000", "2000", "x".repeat(201), PAYEE).ok).toBe(false);
  });

  it("hands back the room there is when the face does not fit", async () => {
    efInvoke.mockResolvedValueOnce({ ok: false, status: 409, code: "special_limit_exceeded", fn: "admin-special-advance-record", error: "refused", data: { limit_cents: 500, max_face_cents: 100 } });
    const r = await recordAdvance({ place_id: PLACE, paid_cents: 100, face_cents: 200, paid_reference: "R", payee_stripe_account_id: PAYEE });
    expect(r).toMatchObject({ ok: false, code: "special_limit_exceeded", limit: { limit_cents: 500, max_face_cents: 100 } });
  });
});

// Closing gives up the face Mesita paid for, for good.
describe("closing an advance", () => {
  it("cannot be sent without the confirmation and a reason", () => {
    expect(statusRequest(ADVANCE, "close", "The place asked to stop", false).ok).toBe(false);
    expect(statusRequest(ADVANCE, "close", "", true).ok).toBe(false);
    expect(statusRequest(ADVANCE, "close", " \n ", true).ok).toBe(false);
    expect(statusRequest(ADVANCE, "close", "x".repeat(501), true).ok).toBe(false);
  });

  it("sends the advance, the action and the reason once confirmed", async () => {
    const built = statusRequest(ADVANCE, "close", " The place asked to stop ", true);
    expect(built).toEqual({ ok: true, body: { advance_id: ADVANCE, action: "close", reason: "The place asked to stop" } });
    if (!built.ok) return;
    efInvoke.mockResolvedValueOnce({ ok: true, status: 200, data: { ok: true } });
    await setAdvanceStatus(built.body);
    expect(efInvoke).toHaveBeenLastCalledWith("admin-special-advance-status", { advance_id: ADVANCE, action: "close", reason: "The place asked to stop" });
  });

  it("lets a pause and a resume through with no reason", () => {
    expect(statusRequest(ADVANCE, "pause", "", false)).toEqual({ ok: true, body: { advance_id: ADVANCE, action: "pause", reason: null } });
    expect(statusRequest(ADVANCE, "resume", "", false).ok).toBe(true);
  });
});

describe("settling a share to return", () => {
  it("needs the bank reference and sends the amount the confirm showed", () => {
    expect(settleRequest("p1", " ", 10_000).ok).toBe(false);
    expect(settleRequest("p1", " SPEI 44 ", 10_000)).toEqual({ ok: true, body: { purchase_id: "p1", reference: "SPEI 44", expected_cents: 10_000 } });
  });
});

// "Selling: yes" tells staff guests can pay for Special credit right now.
describe("sellingNow", () => {
  const place = { place_id: PLACE, currency: "mxn", limit_cents: 1, linked_owed_cents: 0, in_flight_cents: 0, open_face_cents: 0, max_face_cents: 1, stop: null, selling: true, payee_stripe_account_id: PAYEE, payee_stop: null, share_owed_cents: 0, share_return_owed_cents: 0 };
  const advance = { id: ADVANCE, place_id: PLACE, currency: "mxn", paid_cents: 1, face_cents: 2, sold_cents: 0, remaining_face_cents: 2, over_face_cents: 0, paid_reference: "R", payee_stripe_account_id: PAYEE, status: "selling" as const, closed_reason: null, closed_at: null, created_at: "2027-02-11T00:00:00Z", selling: true };
  const d = (o: Partial<AdvancesData>): AdvancesData => ({ flag_on: true, collect_special_share: true, places: [place], advances: [advance], ...o });

  it("says yes only when an advance of the place sells", () => {
    expect(sellingNow(d({}), PLACE)).toEqual({ selling: true, reason: null });
    expect(sellingNow(d({ advances: [] }), PLACE).selling).toBe(false);
    expect(sellingNow(d({ advances: [{ ...advance, status: "paused", selling: false }] }), PLACE).reason).toMatch(/paused/);
  });

  it("says no while either switch is off or the place is stopped", () => {
    expect(sellingNow(d({ flag_on: false }), PLACE).selling).toBe(false);
    expect(sellingNow(d({ collect_special_share: false }), PLACE).reason).toMatch(/share/);
    expect(sellingNow(d({ places: [{ ...place, stop: "no_special_capacity" }] }), PLACE).reason).toMatch(/Growth capacity/);
    expect(sellingNow(d({ places: [{ ...place, stop: "place_closing" }] }), PLACE).reason).toMatch(/closing/);
  });
});

// The same door decides both capacities: the kind is the only thing that
// keeps a decision made on one list from moving the other.
describe("a decision's kind", () => {
  it("is the list's, on the decide and the grant doors", async () => {
    efInvoke.mockResolvedValue({ ok: true, status: 200, data: { ok: true, live: true } });
    await decideCreditLine("l1", "approve", null, "special");
    expect(efInvoke).toHaveBeenLastCalledWith("admin-credit-line-decide", { line_id: "l1", action: "approve", note: null, kind: "special" });
    await decideCreditLine("l2", "reject", "Too soon", "standard");
    expect(efInvoke).toHaveBeenLastCalledWith("admin-credit-line-decide", { line_id: "l2", action: "reject", note: "Too soon", kind: "standard" });
    await grantCreditLine(PLACE, 5_000_000, "Pilot", "special");
    expect(efInvoke).toHaveBeenLastCalledWith("admin-credit-line-grant", { place_id: PLACE, local_cents: 5_000_000, note: "Pilot", kind: "special" });
  });
});

// A failed read is not the flag being off: read as off, Grant would raise the
// balance limit, which never goes down, when Mesita Capital was meant.
describe("reading the Special half", () => {
  const door = (answer: object) =>
    efInvoke.mockImplementation(async (fn: string) => (fn === "admin-special-advances-list" ? answer : { ok: true, status: 200, data: { ok: true } }));

  it("is off only when the door says special_off", async () => {
    door({ ok: false, status: 409, code: "special_off", error: "off" });
    expect(await listCreditLines()).toMatchObject({ ok: true, special: null, special_error: null });
    door({ ok: false, status: 500, code: null, error: "timed out" });
    expect(await listCreditLines()).toMatchObject({ ok: true, special: null, special_error: "timed out" });
  });
});

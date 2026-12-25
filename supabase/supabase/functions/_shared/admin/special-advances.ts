// Admin's four Special doors (MESITA-7718): the list of a place's Menu
// Advances, recording one, pausing / resuming / closing one, and settling
// what a place is owed back of Mesita's share.
//
//   admin-special-advances-list   → special_advances_list
//   admin-special-advance-record  → special_advance_record
//   admin-special-advance-status  → special_advance_set_status
//   admin-special-share-settle    → special_share_return_settle
//
// Each door is super-admin only (requireAdminRequest), reads its body here,
// makes ONE call to its SQL function and answers. The functions are
// service-role only and answer jsonb: { ok: true, ... } or
// { ok: false, code, ...detail }, the refusal style of
// admin_decide_credit_line and wallet_open_purchase.
//
// THE FLAG. While `special_vouchers` is off every door answers 409
// special_off before reading its body's meaning or calling SQL: nothing
// Special is written by a person before the feature is switched on.
//
// NO MONEY MOVES HERE. Recording an advance stores what Mesita already paid
// outside (a bank transfer); settling stores that Mesita already paid a place
// back. `paid_reference` and `reference` are the bank's references: stored,
// answered to the admin who asked, and NEVER written to a log.
//
// ONE PAYEE (MESITA-7767). An advance names who was paid: the place's own
// Stripe account in the payments mode, confirmed by its owner. The admin
// sends the one the list showed (`payee_stripe_account_id`); SQL refuses any
// other, and stores the owner who holds it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";

export type SpecialAdvanceStatus = "selling" | "sold_out" | "paused" | "closed";

/** A Special purchase inside its advance, as special_advances_list answers
 *  it. `share_cents` is Mesita's share stored on the row; `share_owed` what
 *  the place owes because the charge carried none; `share_return_owed` what
 *  Mesita owes the place back after a refund or a lost dispute. */
export type SpecialAdvancePurchase = {
  id: string;
  voucher: "special_small" | "special_big";
  status: string;
  amount_cents: number;
  bonus_cents: number;
  credit_cents: number;
  given_back_cents: number;
  share_cents: number | null;
  fee_collected: string | null;
  fee_refunded_cents: number | null;
  refunded_cents: number | null;
  share_owed: number;
  share_return_owed: number;
  share_return_settled_cents: number;
  share_return_settled_at: string | null;
  share_return_reference: string | null;
  created_at: string;
  paid_at: string | null;
};

/** One Mesita Capital purchase, as special_advances_list answers it. Amounts are in the
 *  place's currency's hundredths. `paid_cents` is what Mesita paid the place
 *  up front; `face_cents` the credit the place then sells; `sold_cents` the
 *  credit sold so far (a purchase waiting for its payment holds its credit
 *  here too); `over_face_cents` what a late payment took past the face.
 *  `selling` is true when it sells right now: its status, its place and both
 *  switches. `paid_reference` is the bank's: Admin only, never logged.
 *  `payee_stripe_account_id` is who was paid, the place's own Stripe account
 *  when it was recorded, and `payee_owner_id` the owner who held it then. */
export type SpecialAdvanceRow = {
  id: string;
  place_id: string;
  place_name: string | null;
  commerce_account_id: string;
  livemode: boolean;
  currency: string;
  paid_cents: number;
  face_cents: number;
  sold_cents: number;
  remaining_face_cents: number;
  over_face_cents: number;
  paid_reference: string;
  payee_stripe_account_id: string;
  payee_owner_id: string;
  status: SpecialAdvanceStatus;
  closed_reason: string | null;
  closed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  selling: boolean;
  special_small_left: number;
  special_big_left: number;
  purchases: SpecialAdvancePurchase[];
};

/** A place's Mesita Capital and what uses it, as special_advances_list
 *  answers it. `max_face_cents` is the largest face a new advance may have;
 *  `stop` why the place sells no Special now (owner_not_current,
 *  guarantor_missing, place_closing, no_special_capacity) or null.
 *  `payee_stripe_account_id` is who a new advance is paid to, the place's
 *  own Stripe account; null with `payee_stop` saying why none can be recorded
 *  (no_payee_account, payee_not_confirmed). */
export type SpecialPlaceRow = {
  place_id: string;
  place_name: string | null;
  currency: string;
  limit_cents: number;
  linked_owed_cents: number;
  in_flight_cents: number;
  open_face_cents: number;
  max_face_cents: number;
  stop: string | null;
  selling: boolean;
  payee_stripe_account_id: string | null;
  payee_stop: string | null;
  share_owed_cents: number;
  share_return_owed_cents: number;
};

/** admin-special-advances-list's answer. */
export type SpecialAdvancesList = {
  ok: true;
  livemode: boolean;
  flag_on: boolean;
  collect_special_share: boolean;
  config: { bonus_bps: number; place_share_bps: number };
  places: SpecialPlaceRow[];
  advances: SpecialAdvanceRow[];
};

export const ADVANCE_ACTIONS = ["pause", "resume", "close"] as const;
export type AdvanceAction = typeof ADVANCE_ACTIONS[number];

/** The longest reason a door accepts, and the longest bank reference (the
 *  SQL functions' own limits). */
export const TEXT_MAX = 500;
export const REFERENCE_MAX = 200;

/** HTTP status by refusal code. A code not listed is a 409: the request was
 *  well formed and the state refuses it. */
const STATUS: Record<string, number> = { bad_request: 400, bad_amount: 400, reference_required: 400, payee_required: 400, reason_required: 400, not_found: 404, special_off: 409 };

/** Every code the four SQL functions answer, in a sentence an admin reads. */
const MESSAGE: Record<string, string> = {
  bad_request: "The request is missing a field or has a bad value",
  bad_amount: "The amounts must be above zero, and the face never below what was paid",
  reference_required: "Write the payment's reference, at most 200 characters",
  reason_required: "Write the reason",
  not_found: "Nothing found with that id",
  special_off: "Special vouchers are switched off",
  no_account: "This place has no open Commerce account",
  payee_required: "Say who was paid: the place's own Stripe account",
  no_payee_account: "This place has no Stripe account of its own to be paid",
  payee_not_confirmed: "The place's owner has not confirmed its Stripe account",
  payee_mismatch: "That is not the place's Stripe account now. Close this and read it again",
  no_special_line: "This place has no live Mesita Capital",
  currency_mismatch: "The place's currency is not its Mesita Capital's",
  duplicate_reference: "An advance with this reference is already recorded for this place",
  special_limit_exceeded: "The face is more than the place's Mesita Capital has room for",
  advance_closed: "A closed advance stays closed",
  not_paused: "Only a paused advance can resume",
  not_special: "That purchase is not a Special voucher",
  nothing_owed: "Nothing is owed back on that purchase",
  amount_changed: "The amount owed changed. Close this and read it again",
};

/** A refusal's answer: the code, a sentence, and whatever detail came with
 *  it, spread at the top level as every money refusal does. Pure. */
export function specialAdminRefusal(code: string, extra: Record<string, unknown> = {}, error?: string): Response {
  return json({ ok: false, code, error: error ?? MESSAGE[code] ?? "The request was refused", ...extra }, STATUS[code] ?? 409);
}

/** Keys that hold a bank reference; never logged. */
const SECRET_KEYS = new Set(["paid_reference", "reference", "share_return_reference", "p_paid_reference", "p_reference"]);

/** An object without its bank references, for a log line. Pure. */
export function withoutReferences(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !SECRET_KEYS.has(k)));
}

const text = (v: unknown, max = TEXT_MAX): string | null => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;
const cents = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

export type RecordInput = { place_id: string; paid_cents: number; face_cents: number | null; paid_reference: string; payee_stripe_account_id: string };

/** A Stripe account id as Stripe writes one. */
const STRIPE_ACCOUNT = /^acct_[A-Za-z0-9_]{1,250}$/;
export type StatusInput = { advance_id: string; action: AdvanceAction; reason: string | null };
export type SettleInput = { purchase_id: string; reference: string; expected_cents: number };

/** admin-special-advance-record's body, or the field that is wrong. The face
 *  is never below what was paid; left out, SQL makes it twice what was paid.
 *  The payee is required: no advance is recorded without saying who was paid.
 *  Pure. */
export function parseRecord(body: Record<string, unknown>): { ok: true; input: RecordInput } | { ok: false; field: string } {
  if (!isUuid(body.place_id)) return { ok: false, field: "place_id" };
  const paid = cents(body.paid_cents);
  if (paid === null) return { ok: false, field: "paid_cents" };
  const given = body.face_cents !== undefined && body.face_cents !== null;
  const face = given ? cents(body.face_cents) : null;
  if (given && (face === null || face < paid)) return { ok: false, field: "face_cents" };
  const ref = text(body.paid_reference, REFERENCE_MAX);
  if (ref === null) return { ok: false, field: "paid_reference" };
  const payee = typeof body.payee_stripe_account_id === "string" ? body.payee_stripe_account_id.trim() : "";
  if (!STRIPE_ACCOUNT.test(payee)) return { ok: false, field: "payee_stripe_account_id" };
  return { ok: true, input: { place_id: body.place_id as string, paid_cents: paid, face_cents: face, paid_reference: ref, payee_stripe_account_id: payee } };
}

/** admin-special-advance-status's body. Closing needs a reason (it is
 *  final); pausing and resuming may carry one. Pure. */
export function parseStatus(body: Record<string, unknown>): { ok: true; input: StatusInput } | { ok: false; field: string } {
  if (!isUuid(body.advance_id)) return { ok: false, field: "advance_id" };
  if (typeof body.action !== "string" || !(ADVANCE_ACTIONS as readonly string[]).includes(body.action)) return { ok: false, field: "action" };
  const action = body.action as AdvanceAction;
  const given = body.reason !== undefined && body.reason !== null && body.reason !== "";
  const reason = text(body.reason);
  if ((given && reason === null) || (action === "close" && reason === null)) return { ok: false, field: "reason" };
  return { ok: true, input: { advance_id: body.advance_id as string, action, reason } };
}

/** admin-special-share-settle's body. `expected_cents` is the amount the admin
 *  confirmed: SQL refuses amount_changed when it is not what is owed. Pure. */
export function parseSettle(body: Record<string, unknown>): { ok: true; input: SettleInput } | { ok: false; field: string } {
  if (!isUuid(body.purchase_id)) return { ok: false, field: "purchase_id" };
  const ref = text(body.reference, REFERENCE_MAX);
  if (ref === null) return { ok: false, field: "reference" };
  const expected = cents(body.expected_cents);
  if (expected === null) return { ok: false, field: "expected_cents" };
  return { ok: true, input: { purchase_id: body.purchase_id as string, reference: ref, expected_cents: expected } };
}

type Rpc = { ok?: boolean; code?: string; [k: string]: unknown };

/** The one call each door makes: the flag, then the SQL function, then its
 *  answer as a Response. `log` is what the success line carries; references
 *  are stripped from it whatever the caller passed. */
async function call(
  admin: SupabaseClient,
  door: string,
  fn: string,
  args: Record<string, unknown>,
  log: Record<string, unknown>,
): Promise<Response> {
  if (!(await flagOn(admin, "special_vouchers"))) return specialAdminRefusal("special_off");
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    console.error(`[${door}]`, JSON.stringify({ fn, error: error.message }));
    return json({ ok: false, error: `${fn}: ${error.message}` }, 500);
  }
  const res = (data ?? {}) as Rpc;
  if (res.ok !== true) {
    const { ok: _ok, code, ...extra } = res;
    console.log(`[${door}]`, JSON.stringify({ ...withoutReferences(log), refused: code ?? "unknown" }));
    return specialAdminRefusal(typeof code === "string" ? code : "bad_request", extra);
  }
  console.log(`[${door}]`, JSON.stringify(withoutReferences(log)));
  return json(res);
}

const badField = (field: string) => specialAdminRefusal("bad_request", { field });

/** admin-special-advances-list: one place's advances, or every place's when
 *  the body names none, newest first, in the payments mode
 *  (SpecialAdvancesList). */
export async function listSpecialAdvances(admin: SupabaseClient, body: Record<string, unknown>, by: string): Promise<Response> {
  const all = body.place_id === undefined || body.place_id === null;
  if (!all && !isUuid(body.place_id)) return badField("place_id");
  const placeId = all ? null : body.place_id as string;
  return await call(admin, "admin-special-advances-list", "special_advances_list", { p_place_id: placeId, p_livemode: paymentsLivemode() }, { place_id: placeId, by });
}

/** admin-special-advance-record: store an advance Mesita already paid, and
 *  the one account it was paid to. */
export async function recordSpecialAdvance(admin: SupabaseClient, body: Record<string, unknown>, by: string): Promise<Response> {
  const parsed = parseRecord(body);
  if (!parsed.ok) return badField(parsed.field);
  const i = parsed.input;
  return await call(admin, "admin-special-advance-record", "special_advance_record", {
    p_place_id: i.place_id, p_livemode: paymentsLivemode(), p_paid_cents: i.paid_cents, p_face_cents: i.face_cents, p_paid_reference: i.paid_reference, p_admin: by,
    p_payee_stripe_account_id: i.payee_stripe_account_id,
  }, { action: "record", place_id: i.place_id, paid_cents: i.paid_cents, face_cents: i.face_cents, payee_stripe_account_id: i.payee_stripe_account_id, by });
}

/** admin-special-advance-status: pause, resume or close one advance. */
export async function setSpecialAdvanceStatus(admin: SupabaseClient, body: Record<string, unknown>, by: string): Promise<Response> {
  const parsed = parseStatus(body);
  if (!parsed.ok) return badField(parsed.field);
  const i = parsed.input;
  return await call(admin, "admin-special-advance-status", "special_advance_set_status", {
    p_advance_id: i.advance_id, p_action: i.action, p_reason: i.reason, p_admin: by,
  }, { advance_id: i.advance_id, action: i.action, by });
}

/** admin-special-share-settle: store that Mesita paid a place back what it
 *  was owed of Mesita's share on one purchase. */
export async function settleSpecialShareReturn(admin: SupabaseClient, body: Record<string, unknown>, by: string): Promise<Response> {
  const parsed = parseSettle(body);
  if (!parsed.ok) return badField(parsed.field);
  const i = parsed.input;
  return await call(admin, "admin-special-share-settle", "special_share_return_settle", {
    p_purchase_id: i.purchase_id, p_reference: i.reference, p_admin: by, p_expected_cents: i.expected_cents,
  }, { action: "settle", purchase_id: i.purchase_id, expected_cents: i.expected_cents, by });
}

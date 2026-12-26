// Approvals › All places › Manage › Advances (MESITA-7725): what the panel
// reads from the Special doors and what it sends them, apart from how it
// draws. Pinned by advances-model.test.ts. Types mirror
// supabase/functions/_shared/admin/special-advances.ts.

import { money } from "@/lib/format";
import { toCents } from "../payments/pricing-rules";

export type AdvanceStatus = "selling" | "sold_out" | "paused" | "closed";

/** A Special purchase inside its advance. `share_owed`: what the place owes
 *  Mesita because the charge carried no share. `share_return_owed`: what
 *  Mesita owes the place back after a refund or a lost dispute. */
export type AdvancePurchase = {
  id: string;
  voucher: string;
  status: string;
  amount_cents: number;
  share_owed: number;
  share_return_owed: number;
  created_at: string;
  paid_at: string | null;
};

/** One advance: what Mesita paid (paid), the credit the place sells for it
 *  (face), the credit sold so far, and what is left. Amounts are in the
 *  place's currency's hundredths; `currency` is stored lower case.
 *  `payee_stripe_account_id` is who was paid: the place's own Stripe account
 *  when it was recorded (MESITA-7767). */
export type Advance = {
  id: string;
  place_id: string;
  currency: string;
  paid_cents: number;
  face_cents: number;
  sold_cents: number;
  remaining_face_cents: number;
  over_face_cents: number;
  paid_reference: string;
  payee_stripe_account_id: string;
  status: AdvanceStatus;
  closed_reason: string | null;
  closed_at: string | null;
  created_at: string;
  /** It sells right now: its status, its place and both switches. */
  selling: boolean;
  purchases?: AdvancePurchase[];
};

/** A place's Mesita Capital and what uses it. `max_face_cents`: the largest
 *  face a new advance may have. `stop`: why the place sells none now, or null.
 *  `payee_stripe_account_id`: who a new advance is paid to, the place's own
 *  Stripe account; null with `payee_stop` saying why none can be recorded. */
export type AdvancePlace = {
  place_id: string;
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

export type AdvancesData = {
  flag_on: boolean;
  collect_special_share: boolean;
  places: AdvancePlace[];
  advances: Advance[];
};

/** What comes with a special_limit_exceeded refusal. */
export type LimitDetail = {
  limit_cents?: number;
  linked_owed_cents?: number;
  in_flight_cents?: number;
  open_face_cents?: number;
  requested_face_cents?: number;
  max_face_cents?: number;
};

export type RecordBody = { place_id: string; paid_cents: number; face_cents: number; paid_reference: string; payee_stripe_account_id: string };
export type StatusBody = { advance_id: string; action: "pause" | "resume" | "close"; reason: string | null };
export type SettleBody = { purchase_id: string; reference: string; expected_cents: number };

type Built<T> = { ok: true; body: T } | { ok: false; error: string };

/** The longest bank reference and the longest reason the doors take. */
export const REFERENCE_MAX = 200;
export const REASON_MAX = 500;

/** The face an advance gets when none is typed: twice what was paid. */
export const defaultFaceCents = (paidCents: number) => paidCents * 2;

const PAYEE_STOP_WORDS: Record<string, string> = {
  no_payee_account: "This place has no Stripe account of its own, so there is nobody to pay.",
  payee_not_confirmed: "The place's owner has not confirmed its Stripe account, so there is nobody to pay yet.",
};

const NO_PAYEE = "The place's Stripe account was not read, so there is nobody to pay.";

/** Who a new advance of this place is paid to: its own Stripe account, or
 *  the sentence that says why none can be recorded. A place that was not
 *  read has no payee. */
export function payeeOf(place: Pick<AdvancePlace, "payee_stripe_account_id" | "payee_stop"> | null): { ok: true; account: string } | { ok: false; error: string } {
  if (place?.payee_stripe_account_id) return { ok: true, account: place.payee_stripe_account_id };
  return { ok: false, error: PAYEE_STOP_WORDS[place?.payee_stop ?? ""] ?? NO_PAYEE };
}

/**
 * What recording an advance sends: exactly the amounts typed, in hundredths,
 * the bank's reference, and the one payee the confirm showed: the place's own
 * Stripe account (the server refuses any other). An empty face is twice what
 * was paid, sent as a number so the server stores the figure the confirm
 * showed. Nothing is sent with no payee, an amount that does not read as
 * money, a face below what was paid, or no reference.
 */
export function recordRequest(placeId: string, paid: string, face: string, reference: string, payee: string | null | undefined): Built<RecordBody> {
  if (!payee) return { ok: false, error: NO_PAYEE };
  const paidCents = toCents(paid);
  if (paidCents === null || paidCents <= 0) return { ok: false, error: "Write the amount Mesita paid." };
  const faceCents = face.trim() === "" ? defaultFaceCents(paidCents) : toCents(face);
  if (faceCents === null || faceCents <= 0) return { ok: false, error: "Write the face as an amount, or leave it empty for twice what was paid." };
  if (faceCents < paidCents) return { ok: false, error: "The face can't be less than what was paid." };
  const ref = reference.trim();
  if (!ref) return { ok: false, error: "Write the bank reference of the payment." };
  if (ref.length > REFERENCE_MAX) return { ok: false, error: `The reference can have at most ${REFERENCE_MAX} characters.` };
  return { ok: true, body: { place_id: placeId, paid_cents: paidCents, face_cents: faceCents, paid_reference: ref, payee_stripe_account_id: payee } };
}

/**
 * What a pause, a resume or a close sends. Closing is final and gives up the
 * face left, so it is built only from the confirm (`confirmed`) and with a
 * reason; pausing and resuming may carry one.
 */
export function statusRequest(advanceId: string, action: StatusBody["action"], reason: string, confirmed: boolean): Built<StatusBody> {
  const text = reason.trim();
  if (action === "close" && !confirmed) return { ok: false, error: "Confirm the close first." };
  if (action === "close" && !text) return { ok: false, error: "Write the reason for closing it." };
  if (text.length > REASON_MAX) return { ok: false, error: `The reason can have at most ${REASON_MAX} characters.` };
  return { ok: true, body: { advance_id: advanceId, action, reason: text || null } };
}

/** What settling a share to return sends: the purchase, the bank's reference
 *  of the payment Mesita made, and the amount the confirm showed. The server
 *  refuses amount_changed when that is no longer what is owed. */
export function settleRequest(purchaseId: string, reference: string, expectedCents: number): Built<SettleBody> {
  const ref = reference.trim();
  if (!ref) return { ok: false, error: "Write the bank reference of the payment." };
  if (ref.length > REFERENCE_MAX) return { ok: false, error: `The reference can have at most ${REFERENCE_MAX} characters.` };
  return { ok: true, body: { purchase_id: purchaseId, reference: ref, expected_cents: expectedCents } };
}

const STOP_WORDS: Record<string, string> = {
  no_special_capacity: "The place has no live Growth capacity",
  place_closing: "Its Merchant account is closing",
  owner_not_current: "The owner has not accepted the current terms",
  guarantor_missing: "The guarantor has not signed",
};

/**
 * Whether the place sells Special vouchers right now and, when it does not,
 * the first reason in the order the sale itself asks: the feature, Mesita's
 * share switch, the place, then its advances.
 */
export function sellingNow(d: AdvancesData, placeId: string): { selling: boolean; reason: string | null } {
  const no = (reason: string) => ({ selling: false, reason });
  if (!d.flag_on) return no("Special vouchers are switched off");
  if (!d.collect_special_share) return no("The switch that collects Mesita's share is off");
  const place = d.places.find((p) => p.place_id === placeId);
  if (!place) return no("The place was not read");
  if (place.stop) return no(STOP_WORDS[place.stop] ?? place.stop.replace(/_/g, " "));
  const own = d.advances.filter((a) => a.place_id === placeId);
  if (own.some((a) => a.selling)) return { selling: true, reason: null };
  if (own.some((a) => a.status === "paused")) return no("Its advance with room is paused");
  return no("No advance with room");
}

export const STATUS_CHIP: Record<AdvanceStatus, { word: string; tone: "success" | "warning" | "neutral" }> = {
  selling: { word: "Selling", tone: "success" },
  sold_out: { word: "Sold out", tone: "neutral" },
  paused: { word: "Paused", tone: "warning" },
  closed: { word: "Closed", tone: "neutral" },
};

/** The refusal of a face that does not fit, with its numbers. */
export function limitRefusalText(l: LimitDetail, currency: string): string {
  const m = (c: number | undefined) => money(c ?? null, currency);
  return `The face does not fit in the place's Growth capacity. Limit ${m(l.limit_cents)}; already linked ${m(l.linked_owed_cents)}${(l.in_flight_cents ?? 0) > 0 ? `; being paid ${m(l.in_flight_cents)}` : ""}; open face ${m(l.open_face_cents)}; asked ${m(l.requested_face_cents)}; the most that fits ${m(l.max_face_cents)}.`;
}

/** A purchase where a share is owed either way. */
export type OwedRow = AdvancePurchase & { currency: string };

export function owedPurchases(advances: readonly Advance[]): OwedRow[] {
  return advances.flatMap((a) =>
    (a.purchases ?? []).filter((p) => p.share_owed > 0 || p.share_return_owed > 0).map((p) => ({ ...p, currency: a.currency })),
  );
}

export const voucherName = (key: string) => (key === "special_small" ? "Special Small" : key === "special_big" ? "Special Big" : key);

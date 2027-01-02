// Approvals › All places › Manage › Advances (MESITA-7725): what the panel
// reads from the Mesita Capital doors and what it sends them, apart from how it
// draws. Pinned by advances-model.test.ts. Types mirror
// supabase/functions/_shared/admin/special-advances.ts.

import { money } from "@/lib/format";
import { toCents } from "../payments/pricing-rules";

export type AdvanceStatus = "selling" | "sold_out" | "paused" | "closed";

/** One advance: what Mesita paid (paid), the credit it bought
 *  (face), the credit resold so far, and what is left. Amounts are in the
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
  paid_reference: string;
  payee_stripe_account_id: string;
  status: AdvanceStatus;
  closed_reason: string | null;
  closed_at: string | null;
  created_at: string;
};

/** A place's Mesita Capital and what uses it. `max_face_cents`: the largest
 *  face a new advance may have.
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
  payee_stripe_account_id: string | null;
  payee_stop: string | null;
};

export type AdvancesData = {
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

export const STATUS_CHIP: Record<AdvanceStatus, { word: string; tone: "success" | "warning" | "neutral" }> = {
  selling: { word: "Open", tone: "success" },
  sold_out: { word: "Sold out", tone: "neutral" },
  paused: { word: "Paused", tone: "warning" },
  closed: { word: "Closed", tone: "neutral" },
};

/** The refusal of a face that does not fit, with its numbers. */
export function limitRefusalText(l: LimitDetail, currency: string): string {
  const m = (c: number | undefined) => money(c ?? null, currency);
  return `The face does not fit in the place's Growth capacity. Limit ${m(l.limit_cents)}; already linked ${m(l.linked_owed_cents)}${(l.in_flight_cents ?? 0) > 0 ? `; being paid ${m(l.in_flight_cents)}` : ""}; open face ${m(l.open_face_cents)}; asked ${m(l.requested_face_cents)}; the most that fits ${m(l.max_face_cents)}.`;
}

"use server";

// Places › Credit lines (MESITA-5409). Types mirror
// supabase/functions/_shared/business/credit-lines.ts and admin_credit_lines.

import { efInvoke } from "@/lib/supabase-ef";

export type AdminCreditLine = {
  id: string;
  place_id: string;
  place_name: string;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: "ecb" | "identity" | "legacy" | "manual";
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  signed_at: string;
  signed_by_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  place_currency: string;
  stripe_charging: boolean;
  limit_cents: number | null;
  outstanding_cents: number;
  place_created_at: string;
  sales_30d_cents: number;
  refunds_90d: number;
  disputes_90d: number;
  /** MESITA-5598: the request's questionnaire as it was asked and answered,
   *  frozen with the signed terms; null on a line sent without one. */
  questionnaire: CreditLineAnswer[] | null;
  /** MESITA-5690: who decided the line (approved, rejected, granted or
   *  withdrew it) and who ended it; null when the account is gone or the line
   *  was decided before anyone was stored. */
  decided_by_email?: string | null;
  ended_by_email?: string | null;
  /** MESITA-6751: when the owner accepted the approved line (live from then);
   *  null while it waits; absent from an older server. */
  accepted_at?: string | null;
  accepted_by_email?: string | null;
  /** MESITA-5690: the line's row in place_credit_line_chain; null on a line
   *  that is not live (pending, rejected, withdrawn, ended). */
  used_cents?: number | null;
  remaining_cents?: number | null;
  /** MESITA-5906: what the place owes that no live line holds (an ended
   *  line's balance beyond the live lines' room); the live lines' used plus
   *  this is outstanding_cents. Absent from a server older than this read. */
  unlined_cents?: number | null;
};

/** One stored answer (`StoredAnswer` in _shared/business/credit-questionnaire.ts):
 *  the question's label as it was asked, the value, and the value as read. */
export type CreditLineAnswer = { key: string; label: string; value: string | number | boolean; display: string };

export type AdminCreditPlace = {
  place_id: string;
  place_name: string;
  currency: string;
  limit_cents: number | null;
  outstanding_cents: number;
  /** MESITA-5724: Mesita's two switches (place_settings.admin_vouchers_off,
   *  admin_pay_off) and the stamp of the last write to either. Absent from a
   *  server older than this read. */
  offers?: PlaceOffers;
  /** MESITA-5735: Mesita closed the place (MESITA-5579): when, by whom, why;
   *  null when open. Absent from a server older than this read. */
  closed?: PlaceClosed | null;
};

export type PlaceClosed = { at: string; by_email: string | null; note: string | null };

/** One guest's balance at the place (admin_place_closure_statement). An open
 *  gift is its sender's; a guest whose account is gone has a null id. */
export type StatementGuest = {
  consumer_id: string | null;
  first_name: string | null;
  last_name: string | null;
  balance_cents: number;
  ledger_cents: number;
  open_gift_cents: number;
};

/** What a place owes Mesita on closure, at face value (MESITA-5579):
 *  owed_cents (the guest rows' sum) + in_flight_cents (purchases still being
 *  paid, not owed) = outstanding_cents, the figure All places shows. */
export type ClosureStatement = {
  place_id: string;
  place_name: string;
  currency: string;
  closed_at: string | null;
  closed_note: string | null;
  owed_cents: number;
  in_flight_cents: number;
  outstanding_cents: number;
  guests: StatementGuest[];
};

export type PlaceOffers = {
  vouchers_off: boolean;
  pay_off: boolean;
  by_email: string | null;
  at: string | null;
  note: string | null;
};

export type CreditLinesData = {
  test_mode: boolean;
  pending: { count: number; oldest_signed_at: string | null };
  lines: AdminCreditLine[];
  places: AdminCreditPlace[];
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string | null };

export async function listCreditLines(): Promise<Result<CreditLinesData>> {
  const r = await efInvoke<Partial<CreditLinesData>>("admin-credit-lines-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    test_mode: r.data.test_mode ?? false,
    pending: r.data.pending ?? { count: 0, oldest_signed_at: null },
    lines: r.data.lines ?? [],
    places: r.data.places ?? [],
  };
}

type LimitMove = { limit_before_cents: number; limit_after_cents: number };

export async function decideCreditLine(
  lineId: string,
  action: "approve" | "reject" | "end",
  note: string | null,
): Promise<Result<LimitMove>> {
  const r = await efInvoke<LimitMove>("admin-credit-line-decide", { line_id: lineId, action, note });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error, code: r.code };
}

/**
 * Mesita switches one of a place's sales off or back on (MESITA-5724) through
 * admin-place-offers-set (MESITA-5557), one switch a call. Off needs a note
 * (the server refuses one without: note_required); on takes one or none.
 */
export async function setPlaceOffer(
  placeId: string,
  which: "vouchers" | "pay",
  off: boolean,
  note: string | null,
): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-place-offers-set", {
    place_id: placeId,
    [which === "vouchers" ? "vouchers_off" : "pay_off"]: off,
    note,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/**
 * Mesita closes a place (MESITA-5735) through admin-place-close (MESITA-5579):
 * the closed stamp and both switches off in one transaction. A note is
 * required (note_required); a second close answers already_closed. No money
 * moves.
 */
export async function closePlace(placeId: string, note: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-place-close", { place_id: placeId, note });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/**
 * Mesita reopens a closed place (MESITA-5906) through admin-place-reopen:
 * the closure cleared, a note required. Mesita's two switches stay off; each
 * is turned back on afterwards with setPlaceOffer. An open place answers
 * not_closed.
 */
export async function reopenPlace(placeId: string, note: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-place-reopen", { place_id: placeId, note });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** The statement of what a place owes, guest by guest, through
 *  admin-place-closure-statement-get (MESITA-5579). Read only. */
export async function readClosureStatement(placeId: string): Promise<Result<{ statement: ClosureStatement }>> {
  const r = await efInvoke<Partial<ClosureStatement>>("admin-place-closure-statement-get", { place_id: placeId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  const d = r.data;
  return {
    ok: true,
    statement: {
      place_id: d.place_id ?? placeId,
      place_name: d.place_name ?? "",
      currency: String(d.currency ?? "").toUpperCase(),
      closed_at: d.closed_at ?? null,
      closed_note: d.closed_note ?? null,
      owed_cents: Number(d.owed_cents ?? 0),
      in_flight_cents: Number(d.in_flight_cents ?? 0),
      outstanding_cents: Number(d.outstanding_cents ?? 0),
      guests: (d.guests ?? []).map((g) => ({
        consumer_id: g.consumer_id ?? null,
        first_name: g.first_name ?? null,
        last_name: g.last_name ?? null,
        balance_cents: Number(g.balance_cents),
        ledger_cents: Number(g.ledger_cents),
        open_gift_cents: Number(g.open_gift_cents),
      })),
    },
  };
}

/** MESITA-7097: an open place guests reported closed, or Google calls closed. */
export type PlaceToCheck = {
  place_id: string;
  place_name: string;
  currency: string;
  google: string | null;
  owed_cents: number;
  reports: number;
  first_report_at: string | null;
};

export type ClosedPlace = {
  place_id: string;
  place_name: string;
  currency: string;
  closed_at: string;
  closed_note: string | null;
  owed_cents: number;
  refund_live: boolean;
};

export type PlaceRefundGuest = {
  id: string;
  consumer_id: string | null;
  first_name: string | null;
  last_name: string | null;
  code: string | null;
  phone: string | null;
  amount_cents: number;
  paid_at: string | null;
  paid_reference: string | null;
};

export type PlaceRefund = {
  id: string;
  place_id: string;
  place_name: string;
  currency: string;
  owed_cents: number;
  status: "open" | "funded" | "completed" | "cancelled";
  opened_at: string;
  note: string | null;
  funded_at: string | null;
  funded_reference: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_note: string | null;
  guests: PlaceRefundGuest[];
};

export type Closures = { check: PlaceToCheck[]; closed: ClosedPlace[]; refunds: PlaceRefund[] };

/** The Closures tab in one read (admin-closures-list, MESITA-7097). */
export async function listClosures(): Promise<Result<Closures>> {
  const r = await efInvoke<Partial<Closures>>("admin-closures-list", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, check: r.data.check ?? [], closed: r.data.closed ?? [], refunds: r.data.refunds ?? [] };
}

/** Staff checked: the place is still open; its waiting reports are answered. */
export async function dismissClosedReports(placeId: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-closed-reports-dismiss", { place_id: placeId });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** Opens a closed place's refund ticket: the guests' credit leaves the ledger
 *  and their amounts are fixed. No money moves. */
export async function openPlaceRefund(placeId: string, note: string | null): Promise<Result<{ owed_cents: number; currency: string; guests: number }>> {
  const r = await efInvoke<{ owed_cents: number; currency: string; guests: number }>("admin-place-refund-open", { place_id: placeId, note });
  return r.ok
    ? { ok: true, owed_cents: Number(r.data.owed_cents), currency: String(r.data.currency ?? "").toUpperCase(), guests: Number(r.data.guests) }
    : { ok: false, error: r.error, code: r.code };
}

/** Records a transfer made by hand (the place's, or one guest's) or cancels
 *  the ticket while the place has not paid. */
export async function updatePlaceRefund(
  refundId: string,
  action: "place_paid" | "guest_paid" | "cancel",
  text: string,
  guestId: string | null,
): Promise<Result<{ status: string }>> {
  const r = await efInvoke<{ status: string }>("admin-place-refund-update", { refund_id: refundId, action, text, guest_id: guestId });
  return r.ok ? { ok: true, status: r.data.status } : { ok: false, error: r.error, code: r.code };
}

export async function grantCreditLine(placeId: string, localCents: number, note: string): Promise<Result<LimitMove>> {
  const r = await efInvoke<LimitMove>("admin-credit-line-grant", { place_id: placeId, local_cents: localCents, note });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error, code: r.code };
}

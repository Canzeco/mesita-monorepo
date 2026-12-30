"use server";

// Revisions › Approvals (MESITA-5409, MESITA-7407). Types mirror
// supabase/functions/_shared/business/credit-lines.ts and admin_credit_lines.

import type { PartnerStanding } from "@/lib/partner-state";
import { efInvoke } from "@/lib/supabase-ef";
import { creditSoldByPlace, decideBody, type SoldWeek } from "./credit-lines-model";

/** A place id no place has: the Special door answers its switches and no
 *  rows, which is all the page asks of it before a place is opened. */
const NO_PLACE = "00000000-0000-4000-8000-000000000000";

export type AdminCreditLine = {
  id: string;
  place_id: string;
  place_name: string;
  /** The new total asked for; null on a granted one. */
  usd_cents: number | null;
  /** The limit it grows from, in US cents; 0 on a first request. */
  raises_from_usd_cents?: number;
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
  /** MESITA-5690: who decided the line (approved, rejected, granted or
   *  withdrew it) and who ended it; null when the account is gone or the line
   *  was decided before anyone was stored. */
  decided_by_email?: string | null;
  ended_by_email?: string | null;
  /** When it went live; null while it waits for Stripe. */
  accepted_at?: string | null;
  /** MESITA-5690: the line's row in place_credit_line_chain; null on a line
   *  that is not live (pending, rejected, withdrawn, ended). */
  used_cents?: number | null;
  remaining_cents?: number | null;
  /** MESITA-5906: what the place owes that no live line holds (an ended
   *  line's balance beyond the live lines' room); the live lines' used plus
   *  this is outstanding_cents. Absent from a server older than this read. */
  unlined_cents?: number | null;
  /** MESITA-7123: the Partner account the line belongs to. A line of one that
   *  is not open is history. Absent from a server older than this read. */
  commerce_account_number?: number;
  commerce_account_status?: CommerceAccountStatus;
  /** MESITA-7125: the guarantors asked on that account, the live one first;
   *  empty until the Partner account terms ask for one. Absent from a server
   *  older than this read. */
  guarantors?: GuarantorEvidence[];
  /** MESITA-7712: the capacity the line is of. Absent from a server older
   *  than this read: standard. */
  kind?: CapacityKind;
};

/** MESITA-7712: the two capacities, each requested and decided apart. */
export type CapacityKind = "standard" | "special";

/** What a place sold in the weeks `admin-voucher-sales-get` covers, price
 *  plus bonus, in its own currency (upper case). */
export type CreditSold = { cents: number; currency: string };

/** MESITA-7725: the Mesita Capital requests, read apart from the standard
 *  ones, and what each place sold lately, to size a limit against. */
export type SpecialRequests = {
  pending: { count: number; oldest_signed_at: string | null };
  lines: AdminCreditLine[];
  /** By place id; null when the sales could not be read. */
  sold: Record<string, CreditSold> | null;
  sold_weeks: number;
  /** The sales read hit its ceiling: every figure is a floor. */
  sold_capped: boolean;
};

/** MESITA-7125: a guarantor's link and, once signed, what proves who signed
 *  (internal.commerce_guarantors_evidence). `live`: the owner's signature
 *  beside it still stands. */
type GuarantorEvidence = {
  id: string;
  state: "invited" | "signed";
  live: boolean;
  invited_at: string;
  invited_by_name: string | null;
  consumer_id: string | null;
  legal_name: string | null;
  phone: string | null;
  email: string | null;
  terms_version: string | null;
  text_sha256: string | null;
  signed_at: string | null;
  ip: string | null;
  user_agent: string | null;
};

/** MESITA-7123: a place's Partner account, as stored. */
export type CommerceAccountStatus = "open" | "payment_due" | "in_collection" | "clearing" | "settled";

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
  /** MESITA-7123: the place's newest Partner account. Absent from a server
   *  older than this read. */
  commerce_account?: {
    /** Absent from a server older than MESITA-7128, as debt_payment is. */
    id?: string;
    number: number;
    status: CommerceAccountStatus;
    /** MESITA-7124: once it ended, what it owes and when it ended. */
    owed_cents?: number | null;
    owed_currency?: string | null;
    terminated_at?: string | null;
    /** MESITA-7180: in collection, and staff said it could not be recovered. */
    not_recovered_at?: string | null;
    debt_payment?: DebtPayment | null;
  } | null;
};

/** MESITA-7128: the payment of an ended account's debt, as Stripe tells it, or
 *  the bank transfer staff recorded. Mirrors AdminDebtPayment
 *  (_shared/business/commerce-debt.ts). */
export type DebtPayment = {
  paid_by: "owner" | "guarantor" | "transfer";
  status: "open" | "clearing" | "settled" | "needs_review" | "refunded" | "disputed";
  review_reason: "amount_mismatch" | "debt_rose" | "not_owed" | "part_refunded" | null;
  dispute_status: string | null;
  debt_cents: number;
  fee_cents: number;
  late_cents: number;
  total_cents: number;
  refunded_cents: number;
  /** The day Stripe says the money arrives: a UTC day. */
  available_on: string | null;
  /** What reached Mesita, its currency, and Stripe's real fee in it. */
  settled_currency: string | null;
  settled_cents: number | null;
  stripe_fee_cents: number | null;
  /** What Stripe's real fee left missing of the debt; 0 for nothing. */
  short_cents: number | null;
  reference: string | null;
  note: string | null;
  paid_at: string | null;
  settled_at: string | null;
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
  /** MESITA-7124: staff may end an account (the commerce_terminate flag). */
  can_terminate: boolean;
  /** MESITA-7725: null while the `special_vouchers` flag is off (the Special
   *  doors answer special_off): the page then draws nothing Special. */
  special: SpecialRequests | null;
  /** Why the Special half could not be read, or null. Set, `special` is null
   *  and nobody knows whether the flag is on: never read it as off. */
  special_error: string | null;
};

/** MESITA-7124: what ending a place's account would do now. */
export type CommerceEnd = {
  commerce_account_id: string;
  currency: string;
  owed_cents: number;
  guests: number;
  gifts: number;
  bids: number;
  /** The money in flight an end waits for, or null. */
  in_flight: string | null;
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string | null };

type SalesWeeks = { capped?: boolean; window_weeks?: number; weeks?: SoldWeek[] };

/** The Special half of the page, or null while the flag is off. The flag is
 *  asked of the Special door itself ("admin-special-advances-list" answers
 *  special_off), so the page and the doors never disagree. Any other failure
 *  is thrown: it does not say the flag is off. */
async function readSpecialRequests(): Promise<SpecialRequests | null> {
  const [door, list] = await Promise.all([
    efInvoke<unknown>("admin-special-advances-list", { place_id: NO_PLACE }),
    efInvoke<Partial<CreditLinesData>>("admin-credit-lines-list", { kind: "special" }),
  ]);
  if (!door.ok && door.code === "special_off") return null;
  if (!door.ok) throw new Error(door.error);
  if (!list.ok) throw new Error(list.error);
  const lines = (list.data.lines ?? []).filter((l) => l.kind === "special");
  const sales = lines.length > 0 ? await efInvoke<SalesWeeks>("admin-voucher-sales-get", {}) : null;
  return {
    pending: list.data.pending ?? { count: 0, oldest_signed_at: null },
    lines,
    sold: sales?.ok ? creditSoldByPlace(sales.data.weeks ?? []) : null,
    sold_weeks: sales?.ok && typeof sales.data.window_weeks === "number" ? sales.data.window_weeks : 12,
    sold_capped: sales?.ok ? sales.data.capped === true : false,
  };
}

export async function listCreditLines(): Promise<Result<CreditLinesData>> {
  const [r, special] = await Promise.all([
    efInvoke<Partial<CreditLinesData>>("admin-credit-lines-list", {}),
    readSpecialRequests().then(
      (data) => ({ data, error: null }),
      (e) => ({ data: null, error: e instanceof Error ? e.message : String(e) }),
    ),
  ]);
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    test_mode: r.data.test_mode ?? false,
    pending: r.data.pending ?? { count: 0, oldest_signed_at: null },
    lines: r.data.lines ?? [],
    places: r.data.places ?? [],
    can_terminate: r.data.can_terminate === true,
    special: special.data,
    special_error: special.error,
  };
}

type LimitMove = { limit_before_cents: number; limit_after_cents: number };

/** Approves or rejects a pending request. `live`: the limit is live now;
 *  false while it waits for the place's Stripe account. `kind` is the list
 *  the decision was made on: the server refuses a line of the other kind
 *  (kind_mismatch) and writes nothing. */
export async function decideCreditLine(
  lineId: string,
  action: "approve" | "reject",
  note: string | null,
  kind: CapacityKind,
): Promise<Result<{ live: boolean }>> {
  const r = await efInvoke<{ live?: boolean }>("admin-credit-line-decide", decideBody(lineId, action, note, kind));
  return r.ok ? { ok: true, live: r.data.live === true } : { ok: false, error: r.error, code: r.code };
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

/**
 * Opens the place's next Partner account (MESITA-7123) through
 * admin-commerce-account-open: a note required; refused unless the last one is
 * settled (not_settled) and Google says the place is operating
 * (not_operating). It starts empty; the owner accepts the terms and asks for a limit again.
 */
export async function openCommerceAccount(placeId: string, note: string): Promise<Result<{ number: number }>> {
  const r = await efInvoke<{ number: number }>("admin-commerce-account-open", { place_id: placeId, note });
  return r.ok ? { ok: true, number: r.data.number } : { ok: false, error: r.error, code: r.code };
}

/** What ending the place's Partner account would do now (MESITA-7124),
 *  through admin-commerce-terminate. Read only. */
export async function previewCommerceEnd(placeId: string): Promise<Result<{ account: CommerceEnd }>> {
  const r = await efInvoke<{ account: CommerceEnd }>("admin-commerce-terminate", { place_id: placeId, action: "preview" });
  return r.ok ? { ok: true, account: r.data.account } : { ok: false, error: r.error, code: r.code };
}

/** Ends the account for good (MESITA-7124): a note required, and the amount
 *  staff read; amount_changed when it is no longer the one. */
export async function terminateCommerce(
  placeId: string,
  commerceAccountId: string,
  expectedCents: number,
  note: string,
): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-commerce-terminate", {
    place_id: placeId,
    action: "terminate",
    commerce_account_id: commerceAccountId,
    expected_cents: expectedCents,
    note,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** Records that the place paid its whole debt by bank transfer (MESITA-7128),
 *  through admin-commerce-debt-transfer. The account settles at once and there
 *  is no undo; amount_mismatch when it is not the whole debt. */
export async function recordDebtTransfer(
  placeId: string,
  commerceAccountId: string,
  amountCents: number,
  reference: string,
  note: string,
): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-commerce-debt-transfer", {
    place_id: placeId,
    commerce_account_id: commerceAccountId,
    amount_cents: amountCents,
    reference,
    note,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** MESITA-7130: an ended account's collection history and its notices, oldest
 *  first. Mirrors commerce_collection_state. */
export type CollectionState = {
  status: Exclude<CommerceAccountStatus, "open">;
  /** MESITA-7180: when staff said it could not be recovered. Absent from a
   *  server older than that. */
  not_recovered_at?: string | null;
  has_guarantor: boolean;
  events: { kind: "sent" | "taken_back" | "not_recovered" | "case_file"; agency: string | null; note: string | null; by_email: string | null; at: string }[];
  /** `sent_on` is a day; `at` is when it was written down. */
  notices: { sent_to: "owner" | "guarantor"; how: "in_app" | "phone" | "email" | "letter"; sent_on: string; note: string | null; by_email: string | null; at: string }[];
};

export type CollectionChange =
  | { action: "send"; agency: string; note: string }
  | { action: "take_back" | "not_recovered"; note: string }
  | { action: "notice"; sent_to: "owner" | "guarantor"; how: "phone" | "email" | "letter"; sent_on: string; note: string };

/** One action on an ended account through admin-commerce-collection; each
 *  answers the history as it stands. */
async function collection(placeId: string, commerceAccountId: string, body: CollectionChange | { action: "read" }): Promise<Result<{ collection: CollectionState }>> {
  const r = await efInvoke<{ collection: CollectionState }>("admin-commerce-collection", { place_id: placeId, commerce_account_id: commerceAccountId, ...body });
  return r.ok ? { ok: true, collection: r.data.collection } : { ok: false, error: r.error, code: r.code };
}
export async function readCollection(placeId: string, commerceAccountId: string) {
  return collection(placeId, commerceAccountId, { action: "read" });
}
export async function changeCollection(placeId: string, commerceAccountId: string, change: CollectionChange) {
  return collection(placeId, commerceAccountId, change);
}

/** The case file as one HTML page (MESITA-7130), through
 *  admin-commerce-case-file, which writes the download in the history. */
export async function downloadCaseFile(placeId: string, commerceAccountId: string, lang: "es" | "en"): Promise<Result<{ filename: string; html: string }>> {
  const r = await efInvoke<{ filename: string; html: string }>("admin-commerce-case-file", { place_id: placeId, commerce_account_id: commerceAccountId, lang });
  return r.ok ? { ok: true, filename: r.data.filename, html: r.data.html } : { ok: false, error: r.error, code: r.code };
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

type ClosedPlace = {
  place_id: string;
  place_name: string;
  currency: string;
  closed_at: string;
  closed_note: string | null;
  owed_cents: number;
};

export type Closures = { check: PlaceToCheck[]; closed: ClosedPlace[] };

/** The Closures tab in one read (admin-closures-list, MESITA-7097). */
export async function listClosures(): Promise<Result<Closures>> {
  const r = await efInvoke<Partial<Closures>>("admin-closures-list", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, check: r.data.check ?? [], closed: r.data.closed ?? [] };
}

/** Staff checked: the place is still open; its waiting reports are answered. */
export async function dismissClosedReports(placeId: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-closed-reports-dismiss", { place_id: placeId });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** MESITA-7658: a place with a Partner account that guests reported closed
 *  or refusing their credit, or that Google calls closed. */
export type PlaceSignal = {
  place_id: string;
  place_name: string;
  google: string | null;
  closed_guests: number;
  closed_since: string | null;
  credit_guests: number;
  credit_since: string | null;
  /** The reports of one kind reached the threshold. */
  over: boolean;
  currency: string | null;
  owed_cents: number;
  guests_holding: number;
  /** The stored status of its last Partner account. */
  commerce: string | null;
  /** The state of that account (MESITA-8171): null when it was not read,
   *  absent from a server older than this read. */
  partner?: PartnerStanding | null;
  commerce_number: number | null;
  signed: boolean;
  vouchers_off: boolean;
  /** The last notice its owner got, and their answer. */
  notice: { sent_at: string; answered_open_at: string | null } | null;
};

export type PlaceSignals = { threshold: { guests: number; days: number }; places: PlaceSignal[] };

/** The Signals tab in one read (admin-place-signals-list). */
export async function listPlaceSignals(): Promise<Result<PlaceSignals>> {
  const r = await efInvoke<Partial<PlaceSignals>>("admin-place-signals-list", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, threshold: r.data.threshold ?? { guests: 3, days: 30 }, places: r.data.places ?? [] };
}

/** Staff checked a signal: the waiting reports of that kind are answered with the note. */
export async function dismissSignal(placeId: string, signal: "closed" | "credits", note: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-closed-reports-dismiss", { place_id: placeId, signal, note });
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** Grants capacity of one kind; the two limits answered are that kind's. */
export async function grantCreditLine(placeId: string, localCents: number, note: string, kind: CapacityKind): Promise<Result<LimitMove>> {
  const r = await efInvoke<LimitMove>("admin-credit-line-grant", { place_id: placeId, local_cents: localCents, note, kind });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error, code: r.code };
}

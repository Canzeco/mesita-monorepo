// THE TICKET STATUS CATALOG (MESITA-5538; Pato, 2026-12-04, Genesis point 17).
// Pato's tickets are four: voucher, bid, visit, refund (2026-12-15,
// MESITA-7131). Two more rows live here because their screens draw the same
// status box: a gift, which is credit sent to a friend, and a reservation,
// which stands beside the tickets and is not one. Each has a fixed list of statuses, a ticket stands on exactly one of them, and no
// status exists outside this file. A status is a key, an English label (the
// same word in every language), a colour, whether it is final, and the
// statuses it may move to.
//
// ONE source, TWO copies: packages/place-profile/src/lib/ticket-catalog.ts is
// the source and supabase/supabase/functions/_shared/tickets/catalog.ts is its
// byte-identical copy. `deno task sync-shared` copies; `sync-shared:check` and
// _shared/guards/ticket-catalog-twin.test.ts refuse drift. It imports nothing,
// so the same bytes compile under Deno and under the package's TypeScript.
//
// FIVE COLOURS. Red joined green, amber, blue and grey with this catalog
// (Genesis F and E3, 2026-12-04), reversing "No red" (MESITA-5279).
//
// FINAL means nothing leaves it: `canMove` refuses every move out of a final
// status. So a voucher's Completed is not final: a refund or the cardholder's
// bank can still reach it.
//
// THE DATABASE STORES OLDER WORDS. Until each emitter moves (F2 to F9) the
// four mappers below read today's stored values into a catalog status, so no
// screen and no function keeps a vocabulary of its own.

export type StatusColor = "green" | "amber" | "blue" | "grey" | "red";

export const STATUS_COLORS: readonly StatusColor[] = ["green", "amber", "blue", "grey", "red"];

/** One row of the catalog. `to`: the statuses of the same type it may move to. */
export type CatalogStatus = {
  key: string;
  label: string;
  color: StatusColor;
  final: boolean;
  to: readonly string[];
};

export const TICKET_CATALOG = {
  reservation: [
    // Requested; no call in progress.
    { key: "pending", label: "Pending", color: "amber", final: false, to: ["calling", "confirmed", "declined", "cancelled", "expired"] },
    // An agent is on the phone with the place now; back to Pending when the call ends with no answer.
    { key: "calling", label: "Calling", color: "blue", final: false, to: ["pending", "confirmed", "declined", "cancelled", "expired"] },
    // The place accepted. A guest who moves the table sends it back to Pending.
    { key: "confirmed", label: "Confirmed", color: "green", final: false, to: ["pending", "cancelled", "completed"] },
    // The place said no.
    { key: "declined", label: "Declined", color: "red", final: true, to: [] },
    // The guest cancelled, the place cancelled a confirmed table, or the place never answered Mesita's calls.
    { key: "cancelled", label: "Cancelled", color: "grey", final: true, to: [] },
    // The calls gave no clear answer, the guest picked no offer, or its time came with no table booked.
    { key: "expired", label: "Expired", color: "grey", final: true, to: [] },
    // The reservation's time passed after confirmation.
    { key: "completed", label: "Completed", color: "green", final: true, to: [] },
  ],
  visit: [
    // A live checkout.
    { key: "in_progress", label: "In progress", color: "amber", final: false, to: ["completed", "cancelled"] },
    // The bill was paid.
    { key: "completed", label: "Completed", color: "green", final: true, to: [] },
    // Ended without payment; carries a reason (VISIT_CANCEL_REASONS).
    { key: "cancelled", label: "Cancelled", color: "red", final: true, to: [] },
  ],
  voucher: [
    // Payment submitted, waiting for Stripe.
    { key: "processing", label: "Processing", color: "amber", final: false, to: ["paid_bonus_pending", "completed", "failed"] },
    // What was paid is credited; the bonus is scheduled.
    { key: "paid_bonus_pending", label: "Paid, bonus pending", color: "blue", final: false, to: ["completed", "disputed", "refunded"] },
    // Everything is credited.
    { key: "completed", label: "Completed", color: "green", final: false, to: ["disputed", "refunded"] },
    // The payment did not go through; nothing was issued.
    { key: "failed", label: "Failed", color: "red", final: true, to: [] },
    // The cardholder's bank opened a chargeback: won goes back; lost stays here
    // until the credit is taken back, then it is Refunded.
    { key: "disputed", label: "Disputed", color: "red", final: false, to: ["paid_bonus_pending", "completed", "refunded"] },
    // The money went back to the card and the credit was removed.
    { key: "refunded", label: "Refunded", color: "grey", final: true, to: [] },
  ],
  gift: [
    // The credit left the sender; no friend has taken it yet.
    { key: "sent", label: "Sent", color: "amber", final: false, to: ["received", "taken_back"] },
    // The friend has the credit.
    { key: "received", label: "Received", color: "green", final: true, to: [] },
    // The sender took it back; the credit returned to them.
    { key: "taken_back", label: "Taken back", color: "grey", final: true, to: [] },
  ],
  // MESITA-6542: a guest's bid for credits, sent to the places they picked.
  bid: [
    // Sent; its bonus is falling; no place has won it yet (a place whose
    // Accept is being charged still reads Live to the guest and to itself).
    { key: "live", label: "Live", color: "amber", final: false, to: ["paid_bonus_pending", "completed", "expired", "cancelled", "failed", "taken"] },
    // A place accepted and the charge went through; the bonus lands 1 hour later.
    { key: "paid_bonus_pending", label: "Paid, bonus pending", color: "blue", final: false, to: ["completed", "disputed", "refunded"] },
    // Everything is credited. Not final: a refund or the cardholder's bank
    // can still reach it, as on a voucher (MESITA-6766).
    { key: "completed", label: "Completed", color: "green", final: false, to: ["disputed", "refunded"] },
    // MESITA-6766: the won bid's purchase is disputed by the cardholder's bank
    // (open, or lost before the credit is taken back), as a voucher's.
    { key: "disputed", label: "Disputed", color: "red", final: false, to: ["paid_bonus_pending", "completed", "refunded"] },
    // MESITA-6766: the won bid's money went back to the card, whole or in part.
    { key: "refunded", label: "Refunded", color: "grey", final: true, to: [] },
    // Its time ran out with no place accepting.
    { key: "expired", label: "Expired", color: "grey", final: true, to: [] },
    // The guest took it back.
    { key: "cancelled", label: "Cancelled", color: "grey", final: true, to: [] },
    // A place accepted but the guest's card was declined; nothing was charged.
    { key: "failed", label: "Failed", color: "red", final: true, to: [] },
    // Business only: another place accepted it first.
    { key: "taken", label: "Taken by another place", color: "grey", final: true, to: [] },
  ],
  // MESITA-7131: what Mesita pays a guest for credit locked at a place whose
  // Commerce account ended. Nothing is final: a bank can send a payout back.
  refund: [
    // The place has not paid Mesita, staff collecting it or not.
    { key: "waiting", label: "Pending", color: "amber", final: false, to: ["clearing", "needs_bank", "ready", "not_recovered"] },
    // MESITA-7180: staff could not recover the money, and Mesita does not pay
    // it. Not final: the place can still pay its debt.
    { key: "not_recovered", label: "Not recovered", color: "red", final: false, to: ["waiting", "clearing", "needs_bank", "ready"] },
    // The place paid; Stripe has not released the money.
    { key: "clearing", label: "Processing", color: "blue", final: false, to: ["waiting", "needs_bank", "ready"] },
    // The guest adds a bank account, or fixes the one that failed.
    { key: "needs_bank", label: "Bank account needed", color: "amber", final: false, to: ["waiting", "ready"] },
    // Mesita sends it next.
    { key: "ready", label: "Processing", color: "blue", final: false, to: ["waiting", "needs_bank", "on_its_way"] },
    // With Stripe and the bank.
    { key: "on_its_way", label: "Sent", color: "blue", final: false, to: ["needs_bank", "problem", "paid"] },
    { key: "paid", label: "Completed", color: "green", final: false, to: ["needs_bank", "problem"] },
    // Mesita fixes it: nothing for the guest to do.
    { key: "problem", label: "In review", color: "amber", final: false, to: ["waiting", "needs_bank", "ready", "on_its_way", "paid"] },
  ],
} as const satisfies Record<string, readonly CatalogStatus[]>;

export type TicketType = keyof typeof TICKET_CATALOG;

export const TICKET_TYPES: readonly TicketType[] = ["reservation", "visit", "voucher", "gift", "bid", "refund"];

/** A status key of one ticket type. */
export type TicketStatusKey<T extends TicketType = TicketType> = (typeof TICKET_CATALOG)[T][number]["key"];

/** Every status of a type, in catalog order. */
export function ticketStatuses(type: TicketType): readonly CatalogStatus[] {
  return TICKET_CATALOG[type];
}

/** The catalog row for a key, or null when the type has no such status. */
export function ticketStatus(type: TicketType, key: string): CatalogStatus | null {
  return ticketStatuses(type).find((s) => s.key === key) ?? null;
}

/** May a ticket of this type move from one status to another? Never out of a
 *  final status, never to or from a status the catalog does not hold, and a
 *  status to itself is not a move. */
export function canMove(type: TicketType, from: string, to: string): boolean {
  const row = ticketStatus(type, from);
  return row !== null && !row.final && row.to.includes(to);
}

// ── Today's stored values ───────────────────────────────────────────────────

/** Every value the status column of each ticket's table can hold today:
 *  reservations.status (the enum reservation_state), pay_bills.status,
 *  wallet_purchases.status, wallet_gifts.status, wallet_bids.status. A refund
 *  stores no status: the server works it out (_shared/refunds/refund.ts). */
export const STORED_STATUSES = {
  reservation: ["pending", "confirmed", "declined", "cancelled", "unreachable", "unresolved"],
  visit: ["open", "sent", "accepted", "declined", "paid", "cancelled", "expired"],
  voucher: ["opening", "open", "paid", "failed", "expired", "refunded", "partly_refunded", "needs_review"],
  gift: ["open", "claimed", "taken_back"],
  bid: ["live", "accepting", "accepted", "expired", "cancelled", "failed"],
  refund: [],
} as const satisfies Record<TicketType, readonly string[]>;

/** A confirmed table reads Completed this long after its time: the guest may
 *  still be sitting at it. The reservation functions' PASSED_GRACE_MS. */
export const RESERVATION_COMPLETED_AFTER_MS = 4 * 3600_000;

/** A reservation row as a catalog status; null for a status the table does
 *  not hold. `attempts_state` is the booking call's own state
 *  (reservation_calls, kind attempt): `running` is a call on the line now.
 *  `pending_until` is the instant a pending ticket stops waiting when that is
 *  later than its time: an open counter-offer waits for the guest until its
 *  deadline, 30 minutes before the latest time the place offered
 *  (MESITA-5917). It never ends a ticket before its own time. */
export function reservationTicketStatus(
  r: { status: string; attempts_state?: string | null; reserved_at: string; pending_until?: string | null },
  nowMs: number,
): TicketStatusKey<"reservation"> | null {
  const at = Date.parse(r.reserved_at);
  const passed = (graceMs: number) => Number.isFinite(at) && at + graceMs < nowMs;
  switch (r.status) {
    case "pending": {
      // Nothing rings after the table's time, and an open offer waits no
      // longer than its deadline.
      const until = r.pending_until ? Date.parse(r.pending_until) : NaN;
      const waiting = Number.isFinite(until) && until >= nowMs;
      if (passed(0) && !waiting) return "expired";
      return r.attempts_state === "running" ? "calling" : "pending";
    }
    case "confirmed":
      return passed(RESERVATION_COMPLETED_AFTER_MS) ? "completed" : "confirmed";
    case "declined":
      return "declined";
    case "cancelled":
    // Every call went unanswered, so Mesita called the request off: the note
    // says the place did not answer (MESITA-7159).
    case "unreachable":
      return "cancelled";
    // The call ended with no table: an unclear answer, a wrong number, an
    // outage, offers nobody picked, a failed move.
    case "unresolved":
      return "expired";
    default:
      return null;
  }
}

/** A pay_bills row as a catalog status; null for a status the table does not
 *  hold. The handshake's steps (open, sent, declined, accepted) are one
 *  In progress. */
export function visitTicketStatus(b: { status: string }): TicketStatusKey<"visit"> | null {
  switch (b.status) {
    case "open":
    case "sent":
    case "accepted":
    case "declined":
      return "in_progress";
    case "paid":
      return "completed";
    case "cancelled":
    case "expired":
      return "cancelled";
    default:
      return null;
  }
}

/** Why a visit ended without payment, in English, as staff read it (Monitor,
 *  the admin console, the waiter). The guest reads VISIT_CANCEL_GUEST.
 *  MESITA-5702: the bill stores its reason (pay_bills.cancel_reason, CHECK:
 *  these keys), written where the bill ends (pay_bill_end). Who sets each:
 *   - the guest: not_my_bill (pay_bill_decline), guest_cancelled (their ✕);
 *   - the waiter's ✕ with a reason picked: not_same_person, wrong_amount,
 *     guest_left, technical_problem, guest_asked, other; with none picked,
 *     waiter_cancelled;
 *   - the system: timed_out (the clock), guest_disconnected and
 *     waiter_disconnected (a silent side), closed (no record of who).
 *  MESITA-6306: wrong_code_limit left with waiter codes; no bill held it. */
export const VISIT_CANCEL_REASONS = {
  not_my_bill: "Not the guest's bill",
  guest_cancelled: "Guest cancelled",
  waiter_cancelled: "Waiter cancelled",
  timed_out: "Timed out",
  guest_disconnected: "Guest disconnected",
  waiter_disconnected: "Waiter disconnected",
  closed: "Closed before it was paid",
  not_same_person: "Not the same person",
  wrong_amount: "Wrong amount",
  guest_left: "Guest left",
  technical_problem: "Technical problem",
  guest_asked: "Guest asked to cancel",
  other: "Other",
} as const;

export type VisitCancelReason = keyof typeof VISIT_CANCEL_REASONS;

/** The reasons a waiter picks when they cancel a checkout (MESITA-5777), in
 *  the order the waiter's page offers them (MESITA-5808). The system's
 *  reasons (timed_out, guest_disconnected, …) are never the waiter's to send;
 *  service-bill-close refuses any other key. */
export const WAITER_CANCEL_REASONS = [
  "not_same_person",
  "wrong_amount",
  "guest_left",
  "technical_problem",
  "guest_asked",
  "other",
] as const satisfies readonly VisitCancelReason[];

export type WaiterCancelReason = (typeof WAITER_CANCEL_REASONS)[number];

/** The longest note a waiter may add to a cancel, in characters
 *  (pay_bills.cancel_note's CHECK). Only "other" offers the note. */
export const WAITER_CANCEL_NOTE_MAX = 140;

/** The same reasons as the guest reads them on their own visit (MESITA-5642):
 *  one whole sentence each, said to the guest, in English, Spanish and
 *  Portuguese (MESITA-5954). */
export const VISIT_CANCEL_GUEST = {
  en: {
    not_my_bill: "You said this was not your bill. Nothing was paid.",
    guest_cancelled: "You cancelled this visit. Nothing was paid.",
    waiter_cancelled: "The waiter cancelled this visit. Nothing was paid.",
    timed_out: "This visit ran out of time. Nothing was paid.",
    guest_disconnected: "You left before the bill was paid. Nothing was paid.",
    waiter_disconnected: "The waiter left before the bill was paid. Nothing was paid.",
    closed: "This visit was closed before it was paid. Nothing was paid.",
    not_same_person: "The waiter cancelled this visit: it was not the same person. Nothing was paid.",
    wrong_amount: "The waiter cancelled this visit: the amount was wrong. Nothing was paid.",
    guest_left: "The waiter cancelled this visit because you had left. Nothing was paid.",
    technical_problem: "The waiter cancelled this visit because of a technical problem. Nothing was paid.",
    guest_asked: "The waiter cancelled this visit at your request. Nothing was paid.",
    other: "The waiter cancelled this visit. Nothing was paid.",
  },
  es: {
    not_my_bill: "Dijiste que esta cuenta no era tuya. No se pagó nada.",
    guest_cancelled: "Cancelaste esta visita. No se pagó nada.",
    waiter_cancelled: "El mesero canceló esta visita. No se pagó nada.",
    timed_out: "Se acabó el tiempo de esta visita. No se pagó nada.",
    guest_disconnected: "Saliste antes de que se pagara la cuenta. No se pagó nada.",
    waiter_disconnected: "El mesero salió antes de que se pagara la cuenta. No se pagó nada.",
    closed: "Esta visita se cerró antes de pagarse. No se pagó nada.",
    not_same_person: "El mesero canceló esta visita: no era la misma persona. No se pagó nada.",
    wrong_amount: "El mesero canceló esta visita: el monto era incorrecto. No se pagó nada.",
    guest_left: "El mesero canceló esta visita porque te habías ido. No se pagó nada.",
    technical_problem: "El mesero canceló esta visita por un problema técnico. No se pagó nada.",
    guest_asked: "El mesero canceló esta visita a petición tuya. No se pagó nada.",
    other: "El mesero canceló esta visita. No se pagó nada.",
  },
  pt: {
    not_my_bill: "Você disse que esta conta não era sua. Nada foi pago.",
    guest_cancelled: "Você cancelou esta visita. Nada foi pago.",
    waiter_cancelled: "O garçom cancelou esta visita. Nada foi pago.",
    timed_out: "O tempo desta visita acabou. Nada foi pago.",
    guest_disconnected: "Você saiu antes de a conta ser paga. Nada foi pago.",
    waiter_disconnected: "O garçom saiu antes de a conta ser paga. Nada foi pago.",
    closed: "Esta visita foi fechada antes de ser paga. Nada foi pago.",
    not_same_person: "O garçom cancelou esta visita: não era a mesma pessoa. Nada foi pago.",
    wrong_amount: "O garçom cancelou esta visita: o valor estava errado. Nada foi pago.",
    guest_left: "O garçom cancelou esta visita porque você tinha ido embora. Nada foi pago.",
    technical_problem: "O garçom cancelou esta visita por um problema técnico. Nada foi pago.",
    guest_asked: "O garçom cancelou esta visita a seu pedido. Nada foi pago.",
    other: "O garçom cancelou esta visita. Nada foi pago.",
  },
} as const satisfies Record<string, Record<VisitCancelReason, string>>;

/** The guest's sentence for a Cancelled visit. `reason` is the answer's
 *  `cancel_reason`; an older answer carries none, so the stored status
 *  decides: `expired` timed out, anything else was closed. `language` is the
 *  app's (i18next's `en`, `es-MX`, `pt-BR`): Spanish for `es`, Portuguese for
 *  `pt`, else English. */
export function visitCancelGuestSentence(
  reason: string | null | undefined,
  storedStatus: string,
  language: string | null | undefined,
): string {
  const lang = (language ?? "").toLowerCase();
  const sentences = VISIT_CANCEL_GUEST[lang.startsWith("es") ? "es" : lang.startsWith("pt") ? "pt" : "en"];
  const known = reason != null && Object.prototype.hasOwnProperty.call(sentences, reason);
  return sentences[known ? (reason as VisitCancelReason) : storedStatus === "expired" ? "timed_out" : "closed"];
}

/** The reason a Cancelled visit carries, from the bill's own record; null on
 *  a visit that is not Cancelled. The stored reason (`cancel_reason`,
 *  MESITA-5702) wins; a row that has none (still on its clock, or read
 *  before it was written) is derived from who ended it. */
export function visitCancelReason(
  b: {
    status: string;
    ended_by?: string | null;
    left_by?: string | null;
    not_mine?: boolean | null;
    cancel_reason?: string | null;
  },
): VisitCancelReason | null {
  if (visitTicketStatus(b) !== "cancelled") return null;
  if (b.cancel_reason != null && Object.prototype.hasOwnProperty.call(VISIT_CANCEL_REASONS, b.cancel_reason)) {
    return b.cancel_reason as VisitCancelReason;
  }
  if (b.not_mine === true) return "not_my_bill";
  if (b.ended_by === "guest") return "guest_cancelled";
  if (b.ended_by === "waiter") return "waiter_cancelled";
  if (b.ended_by === "timer" || b.status === "expired") return "timed_out";
  if (b.left_by === "guest") return "guest_disconnected";
  if (b.left_by === "waiter") return "waiter_disconnected";
  return "closed";
}

/** Stripe's dispute statuses while the bank has not decided. */
export const OPEN_DISPUTE_STATUSES: readonly string[] = [
  "warning_needs_response",
  "warning_under_review",
  "needs_response",
  "under_review",
];

/** Stripe's dispute status once the bank decided against the place. */
export const LOST_DISPUTE_STATUS = "lost";

/** A wallet_purchases row as a catalog status; null for a status the table
 *  does not hold. `bonus_available_at` is when the purchase's bonus entry
 *  lands (null with no bonus). The word is true about the money (MESITA-5643):
 *   - Refunded once money went back, whole or in part (`voucherRefundedLabel`
 *     says which). `needs_review` is two stored cases: never paid (the settle
 *     gave up, the payment's fate unknown) is still Processing; paid is a
 *     refund the credit could not fully cover.
 *   - Disputed while the bank has not decided, on every purchase that still
 *     holds money: `paid`, or refunded in part (`partly_refunded`,
 *     `needs_review` paid). They are the purchases a dispute holds credit on
 *     (MESITA-5578). A whole refund outranks a dispute: nothing is left to
 *     contest.
 *   - Disputed, too, on a `paid` purchase whose dispute is lost: the bank took
 *     the money and the credit is not taken back yet (the reversal failed, or
 *     the charge matched no purchase). It never reads Completed or Paid,
 *     bonus pending. Once the reversal is written the row is no longer `paid`
 *     and reads Refunded. */
export function voucherTicketStatus(
  p: { status: string; dispute_status?: string | null; paid_at?: string | null; bonus_available_at?: string | null },
  nowMs: number,
): TicketStatusKey<"voucher"> | null {
  const open = !!p.dispute_status && OPEN_DISPUTE_STATUSES.includes(p.dispute_status);
  switch (p.status) {
    case "opening":
    case "open":
      return "processing";
    case "failed":
    case "expired":
      return "failed";
    case "refunded":
      return "refunded";
    case "partly_refunded":
      return open ? "disputed" : "refunded";
    case "needs_review":
      if (!p.paid_at) return "processing";
      return open ? "disputed" : "refunded";
    case "paid": {
      if (open || p.dispute_status === LOST_DISPUTE_STATUS) return "disputed";
      const bonusAt = p.bonus_available_at ? Date.parse(p.bonus_available_at) : NaN;
      return Number.isFinite(bonusAt) && bonusAt > nowMs ? "paid_bonus_pending" : "completed";
    }
    default:
      return null;
  }
}

/** The words of a Refunded voucher: "Refunded" when all of what was paid went
 *  back (or the row does not say how much), and the part when only a part
 *  did, as "Refunded MX$200 of MX$1,000". `money` formats centavos in the
 *  purchase's currency; this file imports nothing. A part refund is never
 *  shown as a whole one (MESITA-5643). */
export function voucherRefundedLabel(
  p: { amount_cents?: number | null; refunded_cents?: number | null },
  money: (cents: number) => string,
): string {
  const paid = p.amount_cents ?? 0;
  const back = p.refunded_cents ?? 0;
  return back > 0 && back < paid ? `Refunded ${money(back)} of ${money(paid)}` : "Refunded";
}

/** A wallet_gifts row as a catalog status; null for a status the table does
 *  not hold. The friend's credit lands the moment they take the gift, so a
 *  gift has no hold of its own. */
export function giftTicketStatus(g: { status: string }): TicketStatusKey<"gift"> | null {
  switch (g.status) {
    case "open":
      return "sent";
    case "claimed":
      return "received";
    case "taken_back":
      return "taken_back";
    default:
      return null;
  }
}

/** A wallet_bids row as a catalog status (MESITA-6542); null for a status the
 *  table does not hold. `viewer_place_id` is the place reading it (Business);
 *  absent, the guest reads it. A bid another place accepted, or is being
 *  charged for, reads Taken by another place to every other place. A live
 *  bid past `expires_at` reads Expired before the minute cron writes it.
 *  `bonus_available_at` is when the won bid's bonus lands.
 *
 *  MESITA-6766: a won bid's money is a wallet_purchases row, so an `accepted`
 *  bid reads its purchase (`purchase_status`, `purchase_dispute_status`,
 *  `purchase_paid_at`) by the voucher's rule: Refunded once money went back,
 *  whole or in part (`refunded`, `partly_refunded`, `needs_review` after
 *  payment); Disputed while the bank has not decided on a purchase that
 *  still holds money, or once it decided against the place on a `paid` one.
 *  A whole refund outranks a dispute. An accepted bid was charged, so a
 *  purchase that names no paid_at is read as paid at accept. */
export function bidTicketStatus(
  b: {
    status: string;
    expires_at?: string | null;
    accepted_place_id?: string | null;
    bonus_available_at?: string | null;
    viewer_place_id?: string | null;
    purchase_status?: string | null;
    purchase_dispute_status?: string | null;
    purchase_paid_at?: string | null;
  },
  nowMs: number,
): TicketStatusKey<"bid"> | null {
  const otherPlace = !!b.viewer_place_id && b.accepted_place_id !== b.viewer_place_id;
  switch (b.status) {
    case "live": {
      const until = b.expires_at ? Date.parse(b.expires_at) : NaN;
      return Number.isFinite(until) && until <= nowMs ? "expired" : "live";
    }
    case "accepting":
      return otherPlace ? "taken" : "live";
    case "accepted": {
      if (otherPlace) return "taken";
      if (b.purchase_status) {
        const money = voucherTicketStatus({
          status: b.purchase_status,
          dispute_status: b.purchase_dispute_status ?? null,
          paid_at: b.purchase_paid_at ?? "accepted",
        }, nowMs);
        if (money === "refunded" || money === "disputed") return money;
      }
      const bonusAt = b.bonus_available_at ? Date.parse(b.bonus_available_at) : NaN;
      return Number.isFinite(bonusAt) && bonusAt > nowMs ? "paid_bonus_pending" : "completed";
    }
    case "expired":
      return "expired";
    case "cancelled":
      return "cancelled";
    case "failed":
      return "failed";
    default:
      return null;
  }
}

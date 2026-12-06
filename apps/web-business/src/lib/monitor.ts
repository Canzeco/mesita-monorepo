// Monitor's plain linked lists (MESITA-4538, Pato: "SIMPLE LISTS … the lists
// have ids and those ids redirect to other tickets across the Monitor
// subpages"). The words, formats and links every list shares. A plain module:
// the server sends raw values, this says them.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  giftTicketStatus,
  ticketStatus,
  VISIT_CANCEL_REASONS,
  voucherRefundedLabel,
  type StatusColor,
  type TicketType,
} from "@mesita/place-profile/lib/ticket-catalog";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";
import { dateLocale } from "@/i18n/date-locale";

export const MONITOR_KINDS = ["visits", "vouchers", "gifts", "payments", "credits"] as const;
export type MonitorKind = (typeof MONITOR_KINDS)[number];

export type LinkKind = "visit" | "payment" | "voucher" | "credit";
export type MonitorLink = { kind: LinkKind; id: string };

export type MonitorRow = {
  id: string;
  at: string;
  rank: number;
  /** The guest's per-place key, or null for a deleted guest. */
  customer: string | null;
  other_customer: string | null;
  /** Masked by the server; null with no customer. */
  guest: string | null;
  other: string | null;
  /** The guest's photo and Instagram mark (MESITA-4554). */
  face?: { avatar_url: string | null; instagram: boolean } | null;
  other_face?: { avatar_url: string | null; instagram: boolean } | null;
  /** The currency of every amount on the row, upper case (MESITA-5850): the
   *  row's own, or the place's when it has none (a visit). The server says
   *  it; nothing here guesses one. */
  currency: string;
  payload: Record<string, unknown>;
  links: MonitorLink[];
};

export type MonitorCursor = { rank: number; at: string; id: string } | null;

/** Synthesized by the EF from the raw rows on every load (MESITA-4677). */
export type VisitsAnalytics = {
  visits: number;
  open: number;
  guests: number;
  returning: number;
  visits7d: number;
  visits30d: number;
  billed_cents: number;
  tips_cents: number;
  average_bill_cents: number;
};
export type VouchersAnalytics = {
  vouchers: number;
  guests: number;
  returning: number;
  vouchers7d: number;
  vouchers30d: number;
  paid_cents: number;
  bonus_cents: number;
  refunded_cents: number;
};
/** One currency's total, as the server answers it (MESITA-5868). */
export type CurrencyTotal = { currency: string; cents: number };
/** Gifts (MESITA-5368), from every gift link at the place. */
export type GiftsAnalytics = {
  gifts: number;
  claimed: number;
  waiting: number;
  taken_back: number;
  senders: number;
  friends: number;
  gifts30d: number;
  /** One line per currency the place's gifts are in (MESITA-5868). */
  claimed_value: CurrencyTotal[];
  waiting_value: CurrencyTotal[];
};
/** Customers (MESITA-5368), from every customer row. */
export type CustomersAnalytics = {
  customers: number;
  saved: number;
  visited: number;
  returning: number;
  bought: number;
  visits: number;
  spent_cents: number;
  average_spent_cents: number;
  owed_cents: number;
};
/** Payouts (MESITA-5368), the balance and every payout, live from Stripe.
 *  Each amount is one line per currency the Stripe account holds or pays out
 *  in, Stripe's own, never the place's (MESITA-5868). */
export type PayoutsAnalytics = {
  available: CurrencyTotal[];
  pending: CurrencyTotal[];
  in_transit: CurrencyTotal[];
  paid: CurrencyTotal[];
  payouts: number;
  paid7d: CurrencyTotal[];
  paid30d: CurrencyTotal[];
  failed: number;
};
export type MonitorAnalytics =
  | ({ kind: "visits" } & VisitsAnalytics)
  | ({ kind: "vouchers" } & VouchersAnalytics)
  | ({ kind: "gifts" } & GiftsAnalytics);

export type MonitorPage = {
  test_mode: boolean;
  kind: MonitorKind;
  timezone: string;
  /** The place's currency, upper case, for the page's totals (MESITA-5850). */
  currency: string;
  rows: MonitorRow[];
  next: MonitorCursor;
  /** Visits, Vouchers and Gifts, first unfiltered page only. */
  analytics?: VisitsAnalytics | VouchersAnalytics | GiftsAnalytics;
  /** Vouchers only (MESITA-5649): the line drawn where a refund would be,
   *  from Mesita's configuration. Only Mesita staff refund a voucher purchase. */
  refund_note?: { en: string; es: string } | null;
  /** Vouchers only (MESITA-5876): the ticket's invoice line, the guest's own
   *  wording from Admin › Offers › Checkout copy. */
  invoice_note?: { en: string; es: string } | null;
};

/** One configured line in the reader's language: Spanish for a browser set
 *  to Spanish, else English; null when the server sent none. The console has
 *  no language setting yet, so the browser's is the owner's. */
function noteIn(note: { en: string; es: string } | null | undefined, language: string | null | undefined): string | null {
  if (!note) return null;
  const text = (language ?? "").toLowerCase().startsWith("es") ? note.es : note.en;
  return typeof text === "string" && text.trim() ? text : null;
}

/** A voucher row's refund line in the reader's language, or null. */
export function refundNote(page: Pick<MonitorPage, "refund_note">, language: string | null | undefined): string | null {
  return noteIn(page.refund_note, language);
}

/** The voucher ticket's invoice line in the reader's language: the stored
 *  wording, else VOUCHER_INVOICE_LINE in that language for an answer without
 *  it. */
export function invoiceLine(page: Pick<MonitorPage, "invoice_note">, language: string | null | undefined): string {
  return noteIn(page.invoice_note, language) ?? noteIn(VOUCHER_INVOICE_LINE, language) ?? VOUCHER_INVOICE_LINE.en;
}

export type MonitorFilter = { id?: string | null; customer?: string | null };

export type CustomerRow = {
  customer: string;
  owed_cents: number;
  last_seen: string;
  guest: string;
  face?: { avatar_url: string | null; instagram: boolean } | null;
  /** MESITA-4682: the Customers table's columns, computed by the server. */
  saved: boolean;
  visits: number;
  /** Paid bills and tips, less what was refunded. */
  spent_cents: number;
  vouchers: number;
  /** The place's currency, upper case: what Spent and Credit are in. */
  currency: string;
};
export type CustomerCursor = { owed: number; last_seen: string; key: string } | null;
export type CustomersPage = {
  test_mode: boolean;
  timezone: string;
  /** The place's currency, upper case (MESITA-5850). */
  currency: string;
  count: number;
  owed_cents: number;
  rows: CustomerRow[];
  next: CustomerCursor;
  /** First unfiltered page only (MESITA-5368). */
  analytics?: CustomersAnalytics;
};

export type Payout = {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  arrival_date: string | null;
  created: string | null;
  bank: string | null;
  failure_message: string | null;
};
export type PayoutsAnswer =
  | { state: "ok"; payouts: Payout[]; next: string | null; analytics?: PayoutsAnalytics }
  | { state: "no_account" }
  | { state: "stripe_error" };

// ── Formats ─────────────────────────────────────────────────────────────

/** "MX$1,200", "US$170.50": the one money format, in the currency given.
 *  There is no default (MESITA-5850): a caller passes the row's currency, or
 *  the place's for a total, and one that has neither does not compile. */
export function money(cents: number, currency: string): string {
  return moneyLabel(cents, currency);
}

/** A total per currency, one line each ("MX$1,200" over "US$80"); a dash
 *  when the server answered no currency at all (MESITA-5868). */
export function moneyLines(totals: CurrencyTotal[] | null | undefined): string {
  return totals?.length ? totals.map((t) => money(t.cents, t.currency)).join("\n") : "—";
}

/** Whether a list answer names its currency, on the page and on every row.
 *  One that does not (a server from before MESITA-5850, for the minutes a
 *  deploy takes) is not shown: no screen guesses a currency. */
export function namesCurrency(page: { currency?: unknown; rows?: Array<{ currency?: unknown }> | null }): boolean {
  const named = (v: unknown) => typeof v === "string" && v.trim() !== "";
  return named(page.currency) && (page.rows ?? []).every((r) => named(r.currency));
}

/** MESITA-5832: a list read with no currency named answers this code; the
 *  page says `monitor.currencyMissing` in the owner's language. */
export const CURRENCY_MISSING = "currency_missing";

/** "+MX$50" / "−MX$50" for the credit ledger, in normal ink. */
export function signedMoney(cents: number, currency: string): string {
  if (cents === 0) return money(0, currency);
  return `${cents > 0 ? "+" : "−"}${money(Math.abs(cents), currency)}`;
}

/** "21 Nov, 14:32"; the year only when it is not this year. In the
 *  console's language when given ("21 nov, 14:32", MESITA-5954). */
export function when(iso: string, timezone: string, lng?: string | null): string {
  const d = new Date(iso);
  const thisYear = new Date().toLocaleString("en-GB", { year: "numeric", timeZone: timezone });
  const year = d.toLocaleString("en-GB", { year: "numeric", timeZone: timezone });
  const day = d.toLocaleString(dateLocale(lng, "en-GB"), { day: "numeric", month: "short", timeZone: timezone });
  const time = d.toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone });
  return `${day}${year === thisYear ? "" : ` ${year}`}, ${time}`;
}

/** "23 Nov" for a payout's arrival, in the console's language when given. */
export function day(iso: string, timezone: string, lng?: string | null): string {
  return new Date(iso).toLocaleString(dateLocale(lng, "en-GB"), { day: "numeric", month: "short", timeZone: timezone });
}

/** "2026-11-21T14:32:05-06:00": an instant as ISO-8601 in the place's own
 *  time with its offset, for every CSV export (MESITA-6026). */
export function isoLocal(iso: string, timezone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const local = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${local}${offset < 0 ? "-" : "+"}${hh}:${mm}`;
}

/** "#A1B2C3": the first six hex of an id. The full id is the link target. */
export function shortId(id: string): string {
  return `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** A raw value nobody mapped yet, in sentence case; never blank. */
function raw(v: unknown): string {
  const s = String(v ?? "").replace(/_/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "Unknown";
}

// ── Status words ────────────────────────────────────────────────────────
// A visit, a voucher and a gift are tickets: their word and colour come from
// the ticket status catalog (MESITA-5581), keyed by the `ticket_status` the
// server sends in the payload (MESITA-5544). Payments and payouts are not
// tickets and keep their own words.

const TICKET_TYPE: Partial<Record<MonitorKind, TicketType>> = { visits: "visit", vouchers: "voucher", gifts: "gift" };

/** A ticket's status as the catalog says it: the word and its colour. */
export type RowTicket = { label: string; color: StatusColor };

/** The catalog status of a Visits, Vouchers or Gifts row; null on a kind that
 *  is not a ticket. A key the catalog does not hold (a server older or newer
 *  than this app) reads as its raw word in grey, never blank. A voucher
 *  refunded in part says the part, "Refunded MX$200 of MX$1,000", on the
 *  screen and in the CSV alike (MESITA-5643): a part refund never reads as a
 *  whole one. */
export function rowTicket(kind: MonitorKind, row: MonitorRow): RowTicket | null {
  const type = TICKET_TYPE[kind];
  if (!type) return null;
  const p = row.payload;
  const key = p.ticket_status;
  const status = typeof key === "string" ? ticketStatus(type, key) : null;
  if (!status) return { label: raw(key ?? p.status), color: "grey" };
  if (type === "voucher" && status.key === "refunded") {
    const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const label = voucherRefundedLabel(
      { amount_cents: cents(p.amount_cents), refunded_cents: cents(p.refunded_cents) },
      (c) => money(c, row.currency),
    );
    return { label, color: status.color };
  }
  return { label: status.label, color: status.color };
}

/** Why a visit ended Cancelled, in the catalog's words; null on any other
 *  visit. The server sends the reason's key as `cancel_reason`. */
export function cancelReason(row: MonitorRow, t: TFunction = EN_T): string | null {
  const key = row.payload.cancel_reason;
  if (typeof key !== "string") return null;
  // The catalog carries the same sentences as VISIT_CANCEL_REASONS (en), and
  // es-MX / pt-BR beside them (MESITA-5954).
  return Object.hasOwn(VISIT_CANCEL_REASONS, key) ? t(`monitor.reason.${key}`) : raw(key);
}

/** A payload string with something in it, trimmed; else null. */
function filled(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Which waiter handled a visit (MESITA-5799): the name of the waiter code
 *  entered on the bill, as the code is named now (a disabled code too); null
 *  on a visit no code was entered on, every visit before waiter codes. */
export function waiterName(row: MonitorRow): string | null {
  return filled(row.payload.waiter_name);
}

/** The waiter's note on a cancelled visit (MESITA-5799), exactly as written;
 *  null on any other visit or with none. Free text from the waiter: a screen
 *  prints it as text, never as markup. */
export function cancelNote(row: MonitorRow): string | null {
  return cancelReason(row) ? filled(row.payload.cancel_note) : null;
}

const PAYMENT: Record<string, string> = {
  opening: "Opening",
  open: "Open",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
  partly_refunded: "Partly refunded",
  needs_review: "Needs review",
};
const PAYOUT: Record<string, string> = {
  paid: "Paid",
  in_transit: "In transit",
  pending: "Pending",
  failed: "Failed",
  canceled: "Canceled",
};
/** The cashback line a credit came from (wallet_entries.reason). One line
 *  since MESITA-5124, stored as "returning"; Welcome names receipts from
 *  before. */
const CASHBACK_REASON: Record<string, string> = {
  welcome: "Welcome Cashback",
  returning: "Cashback",
};

/** A cashback line's name, or null for a reason this app does not know. */
export function cashbackReason(reason: unknown): string | null {
  return typeof reason === "string" ? (CASHBACK_REASON[reason] ?? null) : null;
}

export function payoutStatus(status: string): string {
  return PAYOUT[status] ?? raw(status);
}

/** The one status word on a row. */
export function rowStatus(kind: MonitorKind, row: MonitorRow, t: TFunction = EN_T): string {
  const ticket = rowTicket(kind, row);
  if (ticket) return ticket.label;
  if (kind === "payments") return PAYMENT[String(row.payload.status)] ?? raw(row.payload.status);
  return creditLabel(row, t);
}

/** A gift's stored status (wallet_gifts.status) as the catalog's word. */
function giftWord(stored: unknown): string {
  const key = giftTicketStatus({ status: String(stored) });
  return (key && ticketStatus("gift", key)?.label) ?? raw(stored);
}

/** What a credit ledger row is (MESITA-4538, the wallet_entries kind map). */
export function creditLabel(row: MonitorRow, t: TFunction = EN_T): string {
  const p = row.payload;
  const other = row.other ?? t("monitor.credit.aFriend");
  switch (p.kind) {
    case "prepay":
    case "voucher":
      return t("monitor.credit.bought");
    case "bonus":
      return t("monitor.credit.bonus");
    case "cashback": {
      const line = cashbackReason(p.reason);
      return line ? `${t("monitor.credit.cashback")} · ${line}` : t("monitor.credit.cashback");
    }
    // Instagram Stories are gone (MESITA-4766); old story credits still show.
    case "story":
      return t("monitor.credit.story");
    case "spend":
      return t("monitor.credit.spend");
    case "refund":
      return t("monitor.credit.refund");
    case "reversal":
      return t("monitor.credit.reversal");
    case "gift_out":
      if (p.gift_status === "open") return t("monitor.credit.giftOpen");
      return `${t("monitor.credit.giftTo", { name: other })} · ${giftWord(p.gift_status)}`;
    case "gift_in":
      return t("monitor.credit.giftFrom", { name: other });
    case "gift_back":
      return t("monitor.credit.giftBack");
    default:
      return raw(p.kind);
  }
}

/** Whether the status word is worth showing: "Paid" on a paid card payment
 *  is the normal case and only adds noise (MESITA-4554). A ticket always
 *  says its status. */
export function statusWorthShowing(kind: MonitorKind, row: MonitorRow): boolean {
  if (kind === "payments") return row.payload.status !== "paid";
  return true;
}

/** The grey detail after the status: what the row is about. */
export function rowDetail(kind: MonitorKind, row: MonitorRow, t: TFunction = EN_T): string | null {
  const p = row.payload;
  const n = (k: string) => Number(p[k] ?? 0);
  if (kind === "visits") {
    return p.ticket ? t("monitor.detail.ticket", { ticket: String(p.ticket) }) : null;
  }
  if (kind === "vouchers") {
    // The voucher's name is its badge (VoucherBadge); the line keeps the bonus.
    return n("bonus_cents") > 0 ? t("monitor.detail.bonus", { amount: money(n("bonus_cents"), row.currency) }) : null;
  }
  if (kind === "payments") {
    const parts = [
      n("card_cents") > 0 ? t("monitor.detail.card", { amount: money(n("card_cents"), row.currency) }) : null,
      n("credit_cents") > 0 ? t("monitor.detail.credit", { amount: money(n("credit_cents"), row.currency) }) : null,
      n("outside_cents") > 0 ? t("monitor.detail.cash", { amount: money(n("outside_cents"), row.currency) }) : null,
      n("tip_cents") > 0 ? t("monitor.detail.tip", { amount: money(n("tip_cents"), row.currency) }) : null,
      n("refunded_cents") + n("credit_refunded_cents") > 0 ? t("monitor.detail.refunded", { amount: money(n("refunded_cents") + n("credit_refunded_cents"), row.currency) }) : null,
    ].filter(Boolean);
    return parts.join(" · ") || null;
  }
  return null;
}

/** The row's amount on the right, in the row's currency. */
export function rowAmount(kind: MonitorKind, row: MonitorRow, t: TFunction = EN_T): string {
  const p = row.payload;
  const n = (k: string) => Number(p[k] ?? 0);
  if (kind === "visits") return p.bill_cents == null ? t("monitor.waitingBill") : money(n("bill_cents") + n("tip_cents"), row.currency);
  if (kind === "vouchers") return money(n("amount_cents"), row.currency);
  if (kind === "payments") return money(n("amount_cents") + n("tip_cents") + n("outside_cents"), row.currency);
  if (kind === "gifts") return money(n("amount_cents"), row.currency);
  return signedMoney(n("amount_cents"), row.currency);
}

// ── The voucher ticket ──────────────────────────────────────────────────
// Genesis D3 (MESITA-5606, Pato: "clear and graphic"): a voucher row's modal
// draws two bars, what the guest paid split place / Mesita and what the place
// issued split credits now / bonus, then every field. Every figure is one the
// server sent in the row's breakdown (MESITA-5585); nothing here adds,
// subtracts or applies a rate. The modal turns `cents` into a bar width and
// nothing else. Stripe's fee and Mesita's net are not here: admin only.
// Every amount reads in the purchase's own currency (MESITA-5850).

export type SplitTone = "place" | "mesita" | "now" | "bonus";
export type SplitPart = { key: SplitTone; label: string; cents: number; amount: string; note?: string };
export type SplitBar = { title: string; total: string; parts: SplitPart[]; caption?: string };
export type TicketField = { label: string; value: string; status?: StatusColor };
export type VoucherTicket = { paid: SplitBar | null; credits: SplitBar | null; fields: TicketField[] };

/** B6 (Genesis): the invoice is the restaurant's to give, never Mesita's.
 *  The default wording in both languages, for a page that carries no
 *  `invoice_note`: CHECKOUT_COPY_DEFAULTS.invoice of
 *  _shared/wallet/checkout-copy.ts, which monitor.test.ts reads from its
 *  source so the two never part (MESITA-5887). */
export const VOUCHER_INVOICE_LINE: { en: string; es: string } = {
  en: "Need an invoice? Ask the restaurant directly.",
  es: "¿Necesitas factura? Pídela directamente al restaurante.",
};

const PAYMENT_METHOD: Record<string, string> = {
  card: "Card",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
  // An express purchase that has not settled: the wallet is not known yet.
  express: "Apple Pay or Google Pay",
};

/** A whole, non-negative number of cents the server sent; else null. */
function sentCents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/** A Vouchers row as its ticket; null for a row that came without the
 *  breakdown (a purchase the server's second read did not find, or an older
 *  function), which the modal then draws as it always did. */
export function voucherTicket(row: MonitorRow, timezone: string, t: TFunction = EN_T, lng?: string | null): VoucherTicket | null {
  const p = row.payload;
  const paidCents = sentCents(p.paid_cents);
  if (paidCents === null) return null;
  const place = sentCents(p.place_share_cents);
  const mesita = sentCents(p.mesita_share_cents);
  const now = sentCents(p.credits_now_cents);
  const bonus = sentCents(p.bonus_cents);
  const line = sentCents(p.credit_line_cents);
  const refunded = sentCents(p.refunded_cents) ?? 0;
  const lands = typeof p.bonus_available_at === "string" ? p.bonus_available_at : null;
  const shares = place !== null && mesita !== null;

  // A purchase with no stored fee has no shares: no bar and no share lines.
  // The shares are the purchase's originals, recorded on the sale and not
  // taken from the charge, so they read "accrued" and never net of a refund.
  const paid: SplitBar | null =
    shares && paidCents > 0
      ? {
          title: t("monitor.split.paid"),
          total: money(paidCents, row.currency),
          parts: [
            { key: "place", label: "Place", cents: place, amount: money(place, row.currency) },
            { key: "mesita", label: "Mesita", cents: mesita, amount: money(mesita, row.currency) },
          ],
          caption: refunded > 0 ? t("monitor.splitCaptionRefunded") : t("monitor.splitCaption"),
        }
      : null;

  // A bonus the ledger never wrote (an old purchase) has no time to show.
  const hasBonus = bonus !== null && bonus > 0;
  const bonusNote = hasBonus ? (lands ? t("monitor.bonusFrom", { when: when(lands, timezone, lng) }) : t("monitor.bonusUnrecorded")) : undefined;
  const credits: SplitBar | null =
    now !== null && bonus !== null && line !== null && line > 0
      ? {
          title: t("monitor.split.issued"),
          total: money(line, row.currency),
          parts: [
            { key: "now", label: "Credits now", cents: now, amount: money(now, row.currency) },
            ...(hasBonus ? [{ key: "bonus" as const, label: "Bonus", cents: bonus, amount: money(bonus, row.currency), note: bonusNote }] : []),
          ],
        }
      : null;

  const ticket = rowTicket("vouchers", row);
  const method = typeof p.payment_method === "string" ? (PAYMENT_METHOD[p.payment_method] ?? raw(p.payment_method)) : null;
  const fields: TicketField[] = [
    { label: "Guest", value: row.guest ?? "Deleted guest" },
    { label: "Amount paid", value: money(paidCents, row.currency) },
    ...(shares
      ? [
          { label: "Place share (accrued)", value: money(place, row.currency) },
          { label: "Mesita share (accrued)", value: money(mesita, row.currency) },
        ]
      : []),
    ...(now !== null ? [{ label: "Credits now", value: money(now, row.currency) }] : []),
    ...(hasBonus ? [{ label: "Bonus", value: `${money(bonus, row.currency)} · ${bonusNote}` }] : []),
    ...(line !== null ? [{ label: "Credit line drawn", value: money(line, row.currency) }] : []),
    ...(refunded > 0 ? [{ label: "Refunded", value: money(refunded, row.currency) }] : []),
    ...(method ? [{ label: "Payment method", value: method }] : []),
    ...(ticket ? [{ label: "Status", value: ticket.label, status: ticket.color }] : []),
    { label: "Date", value: when(row.at, timezone, lng) },
    { label: "Purchase number", value: shortId(row.id) },
  ];
  return { paid, credits, fields };
}

// ── Links ───────────────────────────────────────────────────────────────

const LINK_LABEL: Record<LinkKind, string> = {
  visit: "Visit",
  payment: "Payment",
  voucher: "Voucher",
  credit: "Credit",
};

export function linkLabel(link: MonitorLink): string {
  return `${LINK_LABEL[link.kind]} ${shortId(link.id)}`;
}

function base(placeId: string): string {
  return `/places/${encodeURIComponent(placeId)}`;
}

/** Where a related row lives: its page, filtered to that one row. */
export function linkHref(placeId: string, link: MonitorLink): string {
  const id = encodeURIComponent(link.id);
  switch (link.kind) {
    case "visit":
      return `${base(placeId)}/visits?id=${id}`;
    case "payment":
      return `${base(placeId)}/money?id=${id}`;
    case "voucher":
      return `${base(placeId)}/vouchers?id=${id}`;
    // No credit ledger page: /credits is the Credit page (MESITA-5460), so a
    // credit movement lands on Vouchers, as the old redirect did.
    case "credit":
      return `${base(placeId)}/vouchers`;
  }
}

/** "Customer #A1B2C3": the first six of the per-place guest key. */
export function customerLabel(customer: string): string {
  return `Customer #${customer.slice(0, 6).toUpperCase()}`;
}

/** One guest on Customers. */
export function customerHref(placeId: string, customer: string): string {
  return `${base(placeId)}/customers?id=${encodeURIComponent(customer)}`;
}

/** The page of one kind filtered to one guest. */
export function customerListHref(placeId: string, page: "views" | "visits" | "vouchers" | "gifts" | "money", customer: string): string {
  return `${base(placeId)}/${page}?customer=${encodeURIComponent(customer)}`;
}

/** A Monitor page with the filters it was read with: its Try again after a
 *  failed read is the same read again (MESITA-5943). */
export function monitorPageHref(placeId: string, page: string, query: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) q.set(k, v);
  const s = q.toString();
  return `${base(placeId)}/${page}${s ? `?${s}` : ""}`;
}

/** A link kind's page, for "+N" overflow: the parent's guest filter there. */
export function linkKindPage(kind: LinkKind): "visits" | "money" | "vouchers" | null {
  if (kind === "visit") return "visits";
  if (kind === "payment") return "money";
  if (kind === "voucher") return "vouchers";
  if (kind === "credit") return null;
  return null;
}

/** A uuid from a search param, or null. */
export function uuidParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f-]{36}$/i.test(s) ? s : null;
}

/** A per-place guest key from a search param, or null. */
export function customerParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f]{32}$/.test(s) ? s : null;
}

export const NOUN: Record<MonitorKind, { one: string; many: string }> = {
  visits: { one: "visit", many: "visits" },
  vouchers: { one: "voucher", many: "vouchers" },
  payments: { one: "payment", many: "payments" },
  credits: { one: "credit movement", many: "credit movements" },
  gifts: { one: "gift", many: "gifts" },
};

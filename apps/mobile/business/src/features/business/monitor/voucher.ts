// The voucher ticket (web-business lib/monitor.ts voucherTicket, Genesis D3):
// two bars, what the guest paid split place / Mesita and what the place
// issued split credits now / bonus, then every field. Every figure is one the
// server sent in the row's breakdown; nothing here adds.

import type { SplitPart } from "@/components/split-bar";

import type { BusinessT } from "../access/words";
import { money, raw, rowTicket, shortId, when, type MonitorRow, type StatusColor } from "./model";

const VOUCHER: Record<string, string> = {
  voucher_200: "Small Voucher",
  voucher_1000: "Medium Voucher",
  voucher_5000: "Big Voucher",
  // MESITA-7718: the Special keys read the plain word until Business has
  // their own (what any key off this list already read).
  special_small: "Voucher",
  special_big: "Voucher",
};

/** The product name of a voucher code; "Voucher" for one off the list. */
export function voucherName(code: unknown): string {
  return typeof code === "string" ? (VOUCHER[code] ?? "Voucher") : "Voucher";
}

export type SplitBarData = { title: string; total: string; parts: SplitPart[]; caption?: string };
export type TicketField = { label: string; value: string; status?: StatusColor };
export type VoucherTicket = { paid: SplitBarData | null; credits: SplitBarData | null; fields: TicketField[] };

/** B6 (Genesis): the invoice is the restaurant's to give, never Mesita's. */
export const VOUCHER_INVOICE_LINE = {
  en: "Need an invoice? Ask the restaurant directly.",
  es: "¿Necesitas factura? Pídela directamente al restaurante.",
};

const PAYMENT_METHOD: Record<string, string> = { card: "Card", apple_pay: "Apple Pay", google_pay: "Google Pay", express: "Apple Pay or Google Pay" };

/** One configured line in the reader's language: Spanish for Spanish, else
 *  English; null when the server sent none. */
export function noteIn(note: { en: string; es: string } | null | undefined, lng: string | null | undefined): string | null {
  if (!note) return null;
  const text = (lng ?? "").toLowerCase().startsWith("es") ? note.es : note.en;
  return typeof text === "string" && text.trim() ? text : null;
}

function sentCents(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/** A Vouchers row as its ticket; null for a row without the breakdown. */
export function voucherTicket(row: MonitorRow, timezone: string, t: BusinessT, lng?: string | null): VoucherTicket | null {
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
  const m = (c: number) => money(c, row.currency);

  const paid: SplitBarData | null =
    shares && paidCents > 0
      ? {
          title: t("monitor.split.paid"),
          total: m(paidCents),
          parts: [
            { tone: "place", label: "Place", cents: place, amount: m(place) },
            { tone: "mesita", label: "Mesita", cents: mesita, amount: m(mesita) },
          ],
          caption: refunded > 0 ? t("monitor.splitCaptionRefunded") : t("monitor.splitCaption"),
        }
      : null;

  const hasBonus = bonus !== null && bonus > 0;
  const bonusNote = hasBonus ? (lands ? t("monitor.bonusFrom", { when: when(lands, timezone, lng) }) : t("monitor.bonusUnrecorded")) : undefined;
  const credits: SplitBarData | null =
    now !== null && bonus !== null && line !== null && line > 0
      ? {
          title: t("monitor.split.issued"),
          total: m(line),
          parts: [
            { tone: "now", label: "Credits now", cents: now, amount: m(now) },
            ...(hasBonus ? [{ tone: "bonus" as const, label: "Bonus", cents: bonus, amount: m(bonus), note: bonusNote }] : []),
          ],
        }
      : null;

  const ticket = rowTicket("vouchers", row);
  const method = typeof p.payment_method === "string" ? (PAYMENT_METHOD[p.payment_method] ?? raw(p.payment_method)) : null;
  const fields: TicketField[] = [
    { label: "Guest", value: row.guest ?? "Deleted guest" },
    { label: "Amount paid", value: m(paidCents) },
    ...(shares
      ? [
          { label: "Place share (accrued)", value: m(place) },
          { label: "Mesita share (accrued)", value: m(mesita) },
        ]
      : []),
    ...(now !== null ? [{ label: "Credits now", value: m(now) }] : []),
    ...(hasBonus ? [{ label: "Bonus", value: `${m(bonus)} · ${bonusNote}` }] : []),
    ...(line !== null ? [{ label: "Credit line drawn", value: m(line) }] : []),
    ...(refunded > 0 ? [{ label: "Refunded", value: m(refunded) }] : []),
    ...(method ? [{ label: "Payment method", value: method }] : []),
    ...(ticket ? [{ label: "Status", value: ticket.label, status: ticket.color }] : []),
    { label: "Date", value: when(row.at, timezone, lng) },
    { label: "Purchase number", value: shortId(row.id) },
  ];
  return { paid, credits, fields };
}

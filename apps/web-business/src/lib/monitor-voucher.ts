// Monitor's voucher ticket (monitor.ts): the modal's two bars and fields, and
// the configured refund and invoice lines in the reader's language.
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";
import { money, raw, shortId, when } from "@/lib/monitor-format";
import { rowTicket } from "@/lib/monitor-status";
import type { MonitorPage, MonitorRow } from "@/lib/monitor-types";
import { word } from "@/i18n/word";

/** One configured line in the reader's language: Spanish when the console's
 *  language is Spanish, else English (a stored line has en and es only);
 *  null when the server sent none. */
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

// ── The voucher ticket ──────────────────────────────────────────────────
// Genesis D3 (MESITA-5606, Pato: "clear and graphic"): a voucher row's modal
// draws two bars, what the guest paid split place / Mesita and what the place
// issued split credits now / bonus, then every field. Every figure is one the
// server sent in the row's breakdown (MESITA-5585); nothing here adds,
// subtracts or applies a rate. The modal turns `cents` into a bar width and
// nothing else. Stripe's fee and Mesita's net are not here: admin only.
// Every amount reads in the purchase's own currency (MESITA-5850).
// A Special row (MESITA-7726: the server names it, `voucher_kind: "special"`)
// reads the same two server figures under other names: place_share_cents is
// "Your share" and mesita_share_cents is "Mesita's share", and the credit it
// issued is "Mesita Capital credit sold", never capacity used.

export type SplitTone = "place" | "mesita" | "now" | "bonus";
type SplitPart = { key: SplitTone; label: string; cents: number; amount: string; note?: string };
export type SplitBar = { title: string; total: string; parts: SplitPart[]; caption?: string };
type TicketField = { label: string; value: string; status?: StatusColor };
type VoucherTicket = { paid: SplitBar | null; credits: SplitBar | null; fields: TicketField[] };

/** B6 (Genesis): the invoice is the restaurant's to give, never Mesita's.
 *  The default wording in both languages, for a page that carries no
 *  `invoice_note`: CHECKOUT_COPY_DEFAULTS.invoice of
 *  _shared/wallet/checkout-copy.ts, which monitor.test.ts reads from its
 *  source so the two never part (MESITA-5887). */
export const VOUCHER_INVOICE_LINE: { en: string; es: string } = {
  get en() { return word("monitor.label.needAnInvoiceAskTheRestaurant"); },
  es: "¿Necesitas factura? Pídela directamente al restaurante.",
};

const PAYMENT_METHOD: Record<string, string> = {
  get card() { return word("monitor.label.card"); },
  get apple_pay() { return word("monitor.label.applePay"); },
  get google_pay() { return word("monitor.label.googlePay"); },
  // An express purchase that has not settled: the wallet is not known yet.
  get express() { return word("monitor.label.applePayOrGooglePay"); },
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
  const special = p.voucher_kind === "special";

  // A purchase with no stored fee has no shares: no bar and no share lines.
  // The shares are the purchase's originals, recorded on the sale and not
  // taken from the charge, so they read "accrued" and never net of a refund.
  const paid: SplitBar | null =
    shares && paidCents > 0
      ? {
          title: t("monitor.split.paid"),
          total: money(paidCents, row.currency),
          parts: [
            { key: "place", label: special ? t("monitor.label.yourShare") : t("common.label.place"), cents: place, amount: money(place, row.currency) },
            { key: "mesita", label: special ? t("monitor.label.mesitasShare") : "Mesita", cents: mesita, amount: money(mesita, row.currency) },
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
            { key: "now", label: t("monitor.label.creditsNow"), cents: now, amount: money(now, row.currency) },
            ...(hasBonus ? [{ key: "bonus" as const, label: t("monitor.label.bonus"), cents: bonus, amount: money(bonus, row.currency), note: bonusNote }] : []),
          ],
        }
      : null;

  const ticket = rowTicket("vouchers", row);
  const method = typeof p.payment_method === "string" ? (PAYMENT_METHOD[p.payment_method] ?? raw(p.payment_method)) : null;
  const fields: TicketField[] = [
    { label: t("common.label.guest"), value: row.guest ?? t("monitor.label.deletedGuest") },
    { label: t("monitor.label.amountPaid"), value: money(paidCents, row.currency) },
    ...(shares
      ? [
          { label: t(special ? "monitor.label.yourShare" : "monitor.label.placeShareAccrued"), value: money(place, row.currency) },
          { label: t(special ? "monitor.label.mesitasShare" : "monitor.label.mesitaShareAccrued"), value: money(mesita, row.currency) },
        ]
      : []),
    ...(now !== null ? [{ label: t("monitor.label.creditsNow"), value: money(now, row.currency) }] : []),
    ...(hasBonus ? [{ label: t("monitor.label.bonus"), value: `${money(bonus, row.currency)} · ${bonusNote}` }] : []),
    ...(line !== null ? [{ label: t(special ? "monitor.label.menuAdvanceCredit" : "monitor.label.balanceLimitUsed"), value: money(line, row.currency) }] : []),
    ...(refunded > 0 ? [{ label: t("monitor.label.refunded"), value: money(refunded, row.currency) }] : []),
    ...(method ? [{ label: t("monitor.label.paymentMethod"), value: method }] : []),
    // MESITA-8051: Stripe's id of the payment, the one the guest's ticket shows.
    ...(typeof p.payment_ref === "string" && p.payment_ref ? [{ label: t("monitor.label.stripeReference"), value: p.payment_ref }] : []),
    ...(ticket ? [{ label: t("common.label.status"), value: ticket.label, status: ticket.color }] : []),
    { label: t("monitor.label.date"), value: when(row.at, timezone, lng) },
    { label: t("monitor.label.purchaseNumber"), value: shortId(row.id) },
  ];
  return { paid, credits, fields };
}

import { z } from "zod";

import { clockTime, moneyLabel } from "@/generated/shared/lib/money";
import type { CatalogTicketStatus } from "@/lib/ticket-status";
import { visitCancelGuestSentence } from "@/generated/shared/lib/ticket-catalog";
import { callEdge } from "@/lib/edge";
import i18n from "@/lib/i18n/config";

import { visitStatus } from "./hub";

/** What a visit's status does not say (the web's VisitSummary): the waiter's
 *  signature still missing, the bill's step, or why a Cancelled one ended
 *  (the catalog's sentence for the guest, in the app's language,
 *  MESITA-5642; an older answer carries no reason). The step is the
 *  handshake's `state`, never the older tab word (MESITA-5804): an accepted
 *  bill, or a read without the step, says nothing. */
export function visitNote(
  key: string,
  v: { state?: string | null; cancel_reason?: string | null; guestTyped: boolean; verified: boolean },
  language: string = i18n.language,
): string | null {
  const t = (k: string) => i18n.t(k, { lng: language });
  if (key === "completed") return v.guestTyped && !v.verified ? t("tickets.visit.waitingSignature") : null;
  if (key === "cancelled") return visitCancelGuestSentence(v.cancel_reason, v.state ?? "", language);
  if (v.state === "open") return t("tickets.step.open");
  return v.state === "sent" || v.state === "declined" ? t("tickets.step.sent") : null;
}

/** One payment of a bill (consumer-bill-get `parts`): its kind ("card",
 *  "outside" for cash), its status, and what it moved. */
export type VisitPart = { id: string; part: string | null; status: string; paidAt: string | null; createdAt: string | null; amountCents: number };

/** A part's state in words, and whether it reads grey; null words when it
 *  is simply Paid on a paid bill (the web's partState, MESITA-6292). Nothing
 *  reads red. Status words stay English (glossary). */
export function partState(p: VisitPart | undefined, guestTab: boolean, tabPaid: boolean): { words: string | null; grey: boolean } {
  if (!p) return { words: i18n.t("tickets.visit.notCharged"), grey: true };
  switch (p.status) {
    case "paid":
      return { words: tabPaid ? null : p.paidAt ? `Paid · ${clockTime(p.paidAt)}` : "Paid", grey: false };
    case "partly_refunded":
      return { words: "Partly refunded", grey: false };
    case "refunded":
      return { words: "Refunded", grey: true };
    case "opening":
    case "open":
      return {
        words: p.part === "card" ? i18n.t("tickets.visit.charging") : guestTab ? i18n.t("pay.pending.waitingWaiter") : i18n.t("tickets.visit.waitingCash"),
        grey: false,
      };
    case "failed":
      return { words: i18n.t("tickets.visit.failed"), grey: false };
    case "expired":
      return { words: i18n.t("tickets.visit.notCharged"), grey: true };
    default:
      return { words: p.status, grey: true };
  }
}

const PART_NAME: Record<string, string> = { card: "tickets.visit.partCard", outside: "pay.code.cashOrCard" };

/** The visit's timeline, oldest first (the web's VisitSummary events):
 *  [when, what, amount]. */
export function visitTimeline(v: Visit): { at: string; label: string; value?: string }[] {
  const m = (c: number) => moneyLabel(c, v.currency);
  const events: { at: string; label: string; value?: string }[] = [];
  if (v.openedAt) events.push({ at: v.openedAt, label: i18n.t("tickets.visit.opened") });
  if (v.billedAt) {
    events.push({
      at: v.billedAt,
      label: v.guestTyped ? i18n.t("tickets.visit.billed") : i18n.t("tickets.visit.billedByWaiter"),
      value: v.billCents != null ? m(v.billCents) : undefined,
    });
  }
  if (v.payingAt) events.push({ at: v.payingAt, label: i18n.t("tickets.visit.chose"), value: v.chosenCents > 0 ? m(v.chosenCents) : undefined });
  for (const p of v.parts) {
    const name = PART_NAME[p.part ?? ""] ? i18n.t(PART_NAME[p.part ?? ""]) : "Payment";
    if (p.createdAt) events.push({ at: p.createdAt, label: i18n.t("tickets.visit.partStarted", { name }), value: p.amountCents > 0 ? m(p.amountCents) : undefined });
    if (p.paidAt) events.push({ at: p.paidAt, label: i18n.t("tickets.visit.partPaid", { name }) });
    else if (p.status === "failed" && p.createdAt) events.push({ at: p.createdAt, label: i18n.t("tickets.visit.partFailed", { name }) });
  }
  if (v.paidAt) events.push({ at: v.paidAt, label: "Paid", value: m(v.totalCents) });
  if (v.verifiedAt) events.push({ at: v.verifiedAt, label: i18n.t("tickets.visit.confirmedByWaiter") });
  if (v.state.key === "cancelled") {
    const end = v.cancelReason === "timed_out" ? { at: v.expiresAt, label: "Expired" } : { at: v.updatedAt, label: "Cancelled" };
    if (end.at) events.push({ at: end.at, label: end.label });
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export type Visit = {
  id: string;
  placeId: string | null;
  place: string;
  /** The visit's one status, from the catalog (MESITA-5580): the box its row wears. */
  state: CatalogTicketStatus<"visit">;
  /** What the status does not say, one quiet sentence; null when nothing. */
  stateNote: string | null;
  currency: string;
  bill: string | null;
  billCents: number | null;
  credit: string;
  creditCents: number;
  card: string;
  cardCents: number;
  cash: string;
  cashCents: number;
  tip: string;
  tipCents: number;
  suggestedTip: string | null;
  total: string;
  paidAt: string | null;
  ticket: string | null;
  guestTyped: boolean;
  verified: boolean;
  testMode: boolean;
  openedAt: string | null;
  billedAt: string | null;
  payingAt: string | null;
  /** The handshake's step (open, sent, accepted, confirming, …). */
  step: string | null;
  /** The waiter's Confirm is running: money is moving. */
  signing: boolean;
  updatedAt: string | null;
  expiresAt: string | null;
  cancelReason: string | null;
  verifiedAt: string | null;
  /** What paid the bill, in cents (the web's VisitSummary, MESITA-6292). */
  totalCents: number;
  chosenCents: number;
  cardBillCents: number;
  cardTipCents: number;
  cashBillCents: number;
  cashTipCents: number;
  /** Each payment of the bill, oldest first, as the server sends them. */
  parts: VisitPart[];
  photo: string | null;
  /** Cashback a bill accepted before cashback went off still earned; null
   *  when none (the server sends none for a new bill). */
  back: { cents: number; currency: string; pending: boolean; availableAt: string | null } | null;
  /** What buying credits here would have saved (MESITA-4878), the server's. */
  prepayTip: { voucher: string; priceCents: number; creditCents: number; savingCents: number } | null;
};

/** Where a bill read by its id stands (the web's GuestTabView): `live` is
 *  still the waiter's, so Pay Bill's QR screen shows it; `confirming` while
 *  the waiter's Confirm runs; `paid` once confirmed; `ended` cancelled or
 *  expired, nothing paid by Mesita. Only the server's status decides. */
export type VisitPhase = "live" | "confirming" | "paid" | "ended";

export function visitPhase(v: { statusKey: string; signing: boolean }): VisitPhase {
  if (v.statusKey === "completed") return "paid";
  if (v.statusKey === "cancelled") return "ended";
  return v.signing ? "confirming" : "live";
}

/** How often a bill still moving is read (the web's POLL_MS). */
export const VISIT_READ_MS = 2_000;

/** One visit, the same read the web ticket uses. */
export function getVisit(id: string, signal?: AbortSignal): Promise<Visit | null> {
  return callEdge(
    "consumer-bill-get",
    { tab_id: id },
    z.object({
      tab: z
        .object({
          tab_id: z.string(),
          state: z.string().nullish().catch(null),
          ticket_status: z.string().nullish().catch(null),
          cancel_reason: z.string().nullish().catch(null),
          currency: z.string().catch("mxn"),
          bill_cents: z.number().nullish().catch(null),
          credit_cents: z.number().catch(0),
          cash_bill_cents: z.number().catch(0),
          cash_tip_cents: z.number().catch(0),
          card_bill_cents: z.number().catch(0),
          card_tip_cents: z.number().catch(0),
          tip_suggested_cents: z.number().nullish().catch(null),
          paid_at: z.string().nullish().catch(null),
          created_at: z.string().nullish().catch(null),
          billed_at: z.string().nullish().catch(null),
          paying_at: z.string().nullish().catch(null),
          verified_at: z.string().nullish().catch(null),
          ticket: z.string().nullish().catch(null),
          origin: z.string().nullish().catch(null),
          test_mode: z.boolean().catch(false),
          signing: z.boolean().optional().catch(undefined),
          updated_at: z.string().nullish().catch(null),
          expires_at: z.string().nullish().catch(null),
          parts: z
            .array(
              z.object({
                id: z.string(),
                part: z.string().nullish().catch(null),
                status: z.string().catch(""),
                paid_at: z.string().nullish().catch(null),
                created_at: z.string().nullish().catch(null),
                credit_cents: z.number().nullish().catch(null),
                cash_cents: z.number().nullish().catch(null),
                card_cents: z.number().nullish().catch(null),
                tip_cents: z.number().nullish().catch(null),
              }),
            )
            .catch([]),
          place: z
            .object({ id: z.string().nullish().catch(null), name: z.string().nullish().catch(null), photo_url: z.string().nullish().catch(null) })
            .nullish()
            .catch(null),
        })
        .nullish()
        .catch(null),
      back: z
        .object({ amount_cents: z.number().catch(0), currency: z.string().catch("mxn"), pending: z.boolean().catch(false), available_at: z.string().nullish().catch(null) })
        .nullish()
        .catch(null),
      prepay_tip: z
        .object({ voucher: z.string(), price_cents: z.number(), credit_cents: z.number(), saving_cents: z.number() })
        .nullish()
        .catch(null),
    }),
    { signal },
  ).then((answer) => {
    const tab = answer.tab;
    if (!tab) return null;
    const tip = tab.cash_tip_cents + tab.card_tip_cents;
    const card = tab.card_bill_cents + tab.card_tip_cents;
    const cash = tab.cash_bill_cents + tab.cash_tip_cents;
    const chosen = tab.credit_cents + cash + card;
    const total = chosen > 0 ? chosen : (tab.bill_cents ?? 0);
    const state = visitStatus(tab);
    const guestTyped = tab.origin === "guest";
    const verified = tab.verified_at != null;
    return {
      id: tab.tab_id,
      state,
      stateNote: visitNote(state.key, { state: tab.state, cancel_reason: tab.cancel_reason, guestTyped, verified }),
      placeId: tab.place?.id ?? null,
      place: tab.place?.name ?? i18n.t("pay.code.aPlace"),
      currency: tab.currency,
      bill: tab.bill_cents == null ? null : moneyLabel(tab.bill_cents, tab.currency),
      billCents: tab.bill_cents ?? null,
      credit: moneyLabel(tab.credit_cents, tab.currency),
      creditCents: tab.credit_cents,
      card: moneyLabel(card, tab.currency),
      cardCents: card,
      cash: moneyLabel(cash, tab.currency),
      cashCents: cash,
      tip: moneyLabel(tip, tab.currency),
      tipCents: tip,
      suggestedTip: tab.tip_suggested_cents && tab.tip_suggested_cents !== tip ? moneyLabel(tab.tip_suggested_cents, tab.currency) : null,
      total: moneyLabel(total, tab.currency),
      paidAt: tab.paid_at ?? null,
      ticket: tab.ticket ?? null,
      guestTyped,
      verified,
      testMode: tab.test_mode,
      openedAt: tab.created_at ?? null,
      billedAt: tab.billed_at ?? null,
      payingAt: tab.paying_at ?? null,
      step: tab.state ?? null,
      signing: tab.signing === true,
      updatedAt: tab.updated_at ?? null,
      expiresAt: tab.expires_at ?? null,
      cancelReason: tab.cancel_reason ?? null,
      verifiedAt: tab.verified_at ?? null,
      totalCents: total,
      chosenCents: chosen,
      cardBillCents: tab.card_bill_cents,
      cardTipCents: tab.card_tip_cents,
      cashBillCents: tab.cash_bill_cents,
      cashTipCents: tab.cash_tip_cents,
      parts: tab.parts.map((p) => ({
        id: p.id,
        part: p.part ?? null,
        status: p.status,
        paidAt: p.paid_at ?? null,
        createdAt: p.created_at ?? null,
        amountCents: (p.card_cents ?? 0) + (p.cash_cents ?? 0) + (p.credit_cents ?? 0) + (p.tip_cents ?? 0),
      })),
      photo: tab.place?.photo_url ?? null,
      back: answer.back && answer.back.amount_cents > 0
        ? { cents: answer.back.amount_cents, currency: answer.back.currency, pending: answer.back.pending, availableAt: answer.back.available_at ?? null }
        : null,
      prepayTip: answer.prepay_tip
        ? { voucher: answer.prepay_tip.voucher, priceCents: answer.prepay_tip.price_cents, creditCents: answer.prepay_tip.credit_cents, savingCents: answer.prepay_tip.saving_cents }
        : null,
    };
  });
}

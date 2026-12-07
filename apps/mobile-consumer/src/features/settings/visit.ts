import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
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

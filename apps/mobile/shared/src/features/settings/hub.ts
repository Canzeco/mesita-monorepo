import { z } from "zod";
import { clock, day } from "@/lib/clock";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { catalogStatus, statusFrom, type CatalogTicketStatus } from "@/lib/ticket-status";
import { giftTicketStatus, visitTicketStatus, voucherTicketStatus } from "@/generated/shared/lib/ticket-catalog";
import { consumerSchema, type Profile } from "@/features/auth";
import { cardExpired } from "@/lib/card";
import { entryKeyOf, type WalletBalance, type WalletEntry, type WalletRead } from "@/features/wallet";
import { callEdge } from "@/lib/edge";
import type { AppLanguage } from "@/lib/i18n/language";

/** Settings › Language (MESITA-5827): a catalog code, or null for Device
 *  language. The same value written again changes nothing. */
export function saveLanguage(locale: AppLanguage | null): Promise<Profile> {
  return callEdge("consumer-profile-update", { locale }, z.object({ consumer: consumerSchema }), { mutation: true }).then(
    (answer) => answer.consumer,
  );
}

/** One refund row; `placeId` and `entryKey` open its ticket (/me/credit),
 *  the web's creditEntryHref. */
export type Refund = { id: string; place: string; amount: string; when: string; placeId: string; entryKey: string };

const money = (cents: number | null, currency: string) => (cents == null ? null : moneyLabel(cents, currency));

/** What a purchase's refund sent back to the card (the web's backToCard):
 *  the server's figure, else (an older server) the credit taken. */
export function backToCard(reversals: { amount_cents: number; refunded_cents?: number | null }[]): number {
  const told = reversals.find((row) => row.refunded_cents != null)?.refunded_cents;
  return told ?? Math.abs(reversals.reduce((n, row) => n + row.amount_cents, 0));
}

/** Settings › Refunds, from the one wallet read (the web's walletRows
 *  refunds, MESITA-3855/4010; ported MESITA-6292): one row per purchase
 *  refunded, its reversals with no payment id grouped by purchase, the money
 *  that went back to the card. Credit given back or taken back on a bill
 *  belongs to that payment, never here. */
export function refundsFrom(answer: Pick<WalletRead, "balances">): Refund[] {
  const rows: Refund[] = [];
  for (const balance of answer.balances) {
    const seen = new Set<string>();
    balance.entries.forEach((entry, index) => {
      if (entry.kind !== "reversal" || entry.payment_id) return;
      const pid = entry.purchase_id;
      if (pid) {
        if (seen.has(pid)) return;
        seen.add(pid);
      }
      const all = pid ? balance.entries.filter((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === pid) : [entry];
      rows.push({
        id: entry.id ?? `${balance.place?.name ?? "place"}-${entry.at}-${index}`,
        place: balance.place?.name ?? i18n.t("pay.code.aPlace"),
        amount: money(backToCard(all), balance.currency) ?? "",
        when: entry.at,
        placeId: balance.place_id || balance.place?.id || "",
        entryKey: entryKeyOf(entry),
      });
    });
  }
  return rows;
}

/** One row of Tickets › Visits: a visit (`kind` "visit", its id the tab's),
 *  or a wallet payment that paid no visit (`kind` "payment", MESITA-6292,
 *  the web's paymentRow), which opens its receipt (`paymentId`), else its
 *  place's Loyalty Card. `at` orders the list; `paymentIds` are a visit's
 *  parts, so its payments are never a second row (one meal, one ticket). */
export type Ticket = {
  id: string;
  kind: "visit" | "payment";
  place: string;
  placeId: string;
  photo: string | null;
  mark: string;
  headline: string;
  /** One quiet line under the headline; empty when nothing. */
  line: string;
  amount: string | null;
  state: CatalogTicketStatus<"visit">;
  at: string | null;
  paymentId: string | null;
  paymentIds: string[];
};

/** A visit is a ticket once money moved (the web's isTicketVisit,
 *  MESITA-3997): Completed, and signed when the guest paid it themselves;
 *  a waiter's bill still open too. A cancelled or expired bill, and the
 *  guest's own bill waiting for the signature, are not tickets. */
export function isTicketVisit(v: { ticket_status?: string | null; state?: string | null; origin?: string | null; verified_at?: string | null }): boolean {
  const key = visitStatus(v).key;
  if (key === "completed") return v.origin !== "guest" || !!v.verified_at;
  return key === "in_progress" && v.origin !== "guest";
}

/** A visit's one status, from the catalog (MESITA-5580), the web's
 *  visitStatus: the server's `ticket_status`, else the catalog's mapper on
 *  the handshake step (`state`); never the older tab word (MESITA-5804). */
export function visitStatus(v: { ticket_status?: string | null; state?: string | null }): CatalogTicketStatus<"visit"> {
  return statusFrom("visit", v.ticket_status, () => visitTicketStatus({ status: v.state ?? "" }) ?? "in_progress");
}

/** A voucher line's one status, from the catalog, the web's voucherStatus
 *  (ticket-rows.ts): the server's `ticket_status`, else the catalog's mapper
 *  on what the wallet lines say: refunded, its card still going through, its
 *  bonus still on hold. */
export function voucherStatus(
  v: { ticket_status?: string | null; refunded: boolean; pending: boolean; bonusPending: boolean },
  nowMs: number = Date.now(),
): TicketStatus {
  return statusFrom("voucher", v.ticket_status, () => {
    const stored = v.refunded ? "refunded" : v.pending ? "open" : "paid";
    const bonusAt = v.bonusPending ? new Date(nowMs + 60_000).toISOString() : null;
    return voucherTicketStatus({ status: stored, bonus_available_at: bonusAt }, nowMs) ?? "completed";
  });
}

/** The stored gift status a gift's ledger line implies, when the read holds
 *  no gift for it (the web's LINE_AS_GIFT). */
const LINE_AS_GIFT: Record<string, string> = { gift_in: "claimed", gift_back: "taken_back", gift_out: "open" };

const GIFT_KINDS = new Set(["gift_out", "gift_in", "gift_back"]);

/** A credit line's one status on its page, the row's, from the catalog (the
 *  web's CreditEntry statusOfEntry): a gift line wears its gift's status
 *  (else the line's own `ticket_status`, else what its kind implies), a
 *  refund reads Refunded, every other line its purchase's voucher status. */
export function creditEntryStatus(
  e: { kind: string; pending: boolean; ticket_status?: string | null },
  facts: { gift?: { status: string; ticket_status?: string | null } | null; refunded: boolean; bonusPending: boolean },
): TicketStatus {
  if (GIFT_KINDS.has(e.kind)) {
    if (facts.gift) return giftStatus(facts.gift);
    return statusFrom("gift", e.ticket_status, () => giftTicketStatus({ status: LINE_AS_GIFT[e.kind] ?? "open" }) ?? "sent");
  }
  if (e.kind === "reversal") return catalogStatus("voucher", "refunded");
  const isBonus = e.kind === "bonus";
  return voucherStatus({
    ticket_status: e.ticket_status,
    refunded: facts.refunded,
    pending: !isBonus && e.pending,
    bonusPending: isBonus ? e.pending : facts.bonusPending,
  });
}

/** A gift's one status, from the catalog: Sent · Received · Taken back. */
export function giftStatus(g: { status: string; ticket_status?: string | null }): CatalogTicketStatus<"gift"> {
  return statusFrom("gift", g.ticket_status, () => giftTicketStatus(g) ?? "sent");
}

/** One page of visits, newest first. `before`: the oldest visit's
 *  created_at the screen already holds (Load more, MESITA-4595); `next` is
 *  the next page's `before`, null when the server says there is no more. */
export type TicketsPage = { tickets: Ticket[]; next: string | null };

export function listTicketsPage(before: string | null, signal?: AbortSignal): Promise<TicketsPage> {
  return callEdge(
    "consumer-visits-list",
    before ? { before } : {},
    z.object({
      truncated: z.boolean().catch(false),
      visits: z
        .array(
          z.object({
            tab_id: z.string(),
            created_at: z.string().nullish().catch(null),
            paid_at: z.string().nullish().catch(null),
            ticket_status: z.string().nullish().catch(null),
            state: z.string().nullish().catch(null),
            origin: z.string().nullish().catch(null),
            verified_at: z.string().nullish().catch(null),
            currency: z.string().catch("mxn"),
            bill_cents: z.number().nullish().catch(null),
            tip_cents: z.number().nullish().catch(null),
            part_payment_ids: z.array(z.string()).catch([]),
            place: z.object({
              id: z.string().nullish().catch(null),
              name: z.string().nullish().catch(null),
              photo_url: z.string().nullish().catch(null),
            }).nullish().catch(null),
          }),
        )
        .catch([]),
    }),
    { signal },
  ).then((answer) => {
    // The cursor is the oldest visit the server sent, shown or not.
    const oldest = answer.visits.reduce<string | null>(
      (min, row) => (row.created_at && (min === null || row.created_at < min) ? row.created_at : min),
      null,
    );
    // Only a visit that is a ticket shows (the web's isTicketVisit, MESITA-6292).
    const tickets = answer.visits.filter(isTicketVisit).map((row): Ticket => {
      const tip = row.tip_cents ?? 0;
      const total = row.bill_cents == null ? null : (row.bill_cents + tip);
      // Open and the label are one read of the catalog status (MESITA-5642):
      // a row is open exactly when it reads In progress.
      const state = visitStatus(row);
      const open = state.key === "in_progress";
      const mark = open ? state.label : "";
      return {
        id: row.tab_id,
        kind: "visit",
        place: row.place?.name ?? i18n.t("pay.code.aPlace"),
        placeId: row.place?.id ?? "",
        photo: row.place?.photo_url ?? null,
        mark,
        state,
        headline: total == null ? (open ? i18n.t("tickets.row.waitingBill") : "") : (money(total, row.currency) ?? ""),
        line: "",
        amount: money(row.bill_cents ?? null, row.currency),
        at: row.paid_at ?? row.created_at ?? null,
        paymentId: null,
        paymentIds: row.part_payment_ids,
      };
    });
    return { tickets, next: answer.truncated && oldest ? oldest : null };
  });
}

type PayEntry = Pick<WalletEntry, "kind" | "amount_cents" | "at" | "pending">;

/** One wallet payment as a Visits row (the web's paymentRow, MESITA-4001):
 *  credits spent read "−MX$X"; with no spend line it reads "Payment", no
 *  sign. Credit taken back or given back on it is words on its line. A
 *  payment is a paid bill: Completed. */
function paymentTicket(
  key: string,
  balance: Pick<WalletBalance, "place_id" | "place" | "currency">,
  group: PayEntry[],
  paymentId: string | null,
): Ticket {
  const cur = balance.currency;
  const total = (kind: string) => Math.abs(group.filter((e) => e.kind === kind).reduce((n, e) => n + e.amount_cents, 0));
  const credits = total("spend");
  const takenBack = total("reversal");
  const givenBack = total("refund");
  const spent = credits > 0;
  return {
    id: key,
    kind: "payment",
    place: balance.place?.name ?? i18n.t("pay.code.aPlace"),
    placeId: balance.place_id || balance.place?.id || "",
    photo: balance.place?.photo ?? null,
    mark: "",
    state: catalogStatus("visit", "completed"),
    headline: spent ? `−${money(credits, cur)}` : i18n.t("pay.strip.payment"),
    line: [
      spent ? "Credits" : null,
      takenBack > 0 ? i18n.t("tickets.row.takenBack", { amount: `−${money(takenBack, cur)}` }) : null,
      givenBack > 0 ? i18n.t("tickets.row.givenBack", { amount: `+${money(givenBack, cur)}` }) : null,
      group.some((e) => e.pending) ? i18n.t("tickets.row.pending") : null,
    ]
      .filter(Boolean)
      .join(" · "),
    amount: spent ? money(credits, cur) : null,
    at: group.map((e) => e.at).sort()[0] ?? null,
    paymentId,
    paymentIds: paymentId ? [paymentId] : [],
  };
}

/** Every wallet payment, one row each (the web's walletRows payments): a
 *  payment's spends, reversals and refunds grouped by its id; a spend from
 *  before payments had ids is its own row with no receipt. */
export function paymentTickets(answer: Pick<WalletRead, "balances">): Ticket[] {
  const out: Ticket[] = [];
  for (const balance of answer.balances) {
    const byPayment = new Map<string, PayEntry[]>();
    balance.entries.forEach((e, i) => {
      if (e.payment_id && (e.kind === "spend" || e.kind === "reversal" || e.kind === "refund")) {
        byPayment.set(e.payment_id, [...(byPayment.get(e.payment_id) ?? []), e]);
        return;
      }
      if (e.kind === "spend") out.push(paymentTicket(`p-${balance.place_id}-${e.at}-${i}`, balance, [e], null));
    });
    for (const [id, group] of byPayment) out.push(paymentTicket(`p-${id}`, balance, group, id));
  }
  return out;
}

/** Tickets › Visits (the web's MeLists, MESITA-6292): the visits, then every
 *  payment that paid none of them. While older visits are unread (`cutoff`,
 *  the oldest visit held), nothing older shows, so a fetched page never
 *  lands among rows already on screen. In progress first, soonest first;
 *  then the rest, newest first. */
export function visitsWithPayments(visits: Ticket[], payments: Ticket[], cutoff: string | null): Ticket[] {
  const paid = new Set(visits.flatMap((v) => v.paymentIds));
  const cut = cutoff ? Date.parse(cutoff) : null;
  const rows = [
    ...visits,
    ...payments.filter((p) => !(p.paymentId && paid.has(p.paymentId)) && (cut === null || !p.at || Date.parse(p.at) >= cut)),
  ];
  const t = (r: Ticket) => (r.at ? Date.parse(r.at) : 0);
  const open = rows.filter((r) => r.state.key === "in_progress").sort((a, b) => t(a) - t(b));
  const rest = rows.filter((r) => r.state.key !== "in_progress").sort((a, b) => t(b) - t(a));
  return [...open, ...rest];
}

/** The newest page of visits: Me's open-ticket count. */
export function listTickets(signal?: AbortSignal): Promise<Ticket[]> {
  return listTicketsPage(null, signal).then((page) => page.tickets);
}

export type SavedCard = { id: string; brand: string; last4: string; exp: string; expired: boolean };

/** The guest's default way to pay (consumers.pay_method, MESITA-4502/4526):
 *  the web's PayMethod. Null: never chosen, which reads as the saved card. */
export type PayMethod = "card" | "apple_pay" | "google_pay";

export function payMethodOf(value: unknown): PayMethod | null {
  return value === "card" || value === "apple_pay" || value === "google_pay" ? value : null;
}

/** How many cards a guest may save (the web's MAX_SAVED_CARDS, MESITA-4590);
 *  the too_many refusal line reads it as {{max}} (MESITA-5999). */
export const MAX_SAVED_CARDS = 3;

export function listCards(signal?: AbortSignal): Promise<{ cards: SavedCard[]; testMode: boolean; payMethod: PayMethod | null }> {
  return callEdge(
    "consumer-cards-list",
    {},
    z.object({
      test_mode: z.boolean().catch(false),
      pay_method: z.unknown().optional(),
      cards: z
        .array(
          z.object({
            id: z.string(),
            brand: z.string().catch("card"),
            last4: z.string().catch(""),
            exp_month: z.number().catch(0),
            exp_year: z.number().catch(0),
          }),
        )
        .catch([]),
    }),
    { signal },
  ).then((answer) => ({
    testMode: answer.test_mode,
    payMethod: payMethodOf(answer.pay_method),
    cards: answer.cards.map((card) => ({
      id: card.id,
      brand: card.brand,
      last4: card.last4,
      exp: card.exp_month && card.exp_year ? `${String(card.exp_month).padStart(2, "0")}/${String(card.exp_year % 100).padStart(2, "0")}` : "",
      expired: cardExpired(card),
    })),
  }));
}

export function removeCard(id: string): Promise<void> {
  return callEdge("consumer-card-remove", { payment_method_id: id }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** Save the default way to pay (consumer-pay-method-set, MESITA-4502). */
export function setPayMethod(payMethod: PayMethod): Promise<void> {
  return callEdge("consumer-pay-method-set", { pay_method: payMethod }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** A SetupIntent for one new card (the web's apiStartCardSetup, MESITA-4065):
 *  the add-card screen confirms it with Stripe's native CardField. Refusals
 *  arrive as EdgeError with a code from CARD_REFUSAL (too_many, setup_failed,
 *  payments_unavailable, update_app). */
export function startCardSetup(): Promise<{ clientSecret: string; publishableKey: string; testMode: boolean }> {
  return callEdge(
    "consumer-card-add",
    {},
    z.object({
      client_secret: z.string(),
      publishable_key: z.string(),
      setup_intent_id: z.string().catch(""),
      test_mode: z.boolean().catch(false),
    }),
    { mutation: true },
  ).then((answer) => ({ clientSecret: answer.client_secret, publishableKey: answer.publishable_key, testMode: answer.test_mode }));
}

/** The server's refusal line for a failed add-card or set-default call, the
 *  web's CARD_REFUSAL (lib/api/cards.ts). */
// Catalog keys (MESITA-5833); the screen reads them with t().
export const CARD_REFUSAL: Record<string, string> = {
  sign_in: "me.methods.refusal.sign_in",
  too_many: "me.methods.refusal.too_many",
  not_found: "me.methods.refusal.not_found",
  setup_failed: "me.methods.refusal.setup_failed",
  payments_unavailable: "me.methods.refusal.payments_unavailable",
  update_app: "me.methods.refusal.update_app",
  remove_failed: "me.methods.removeFailed",
};


export function setInstagramHandle(handle: string): Promise<void> {
  return callEdge("consumer-instagram-claim", { action: "set", handle }, z.object({ handle: z.string() }), {
    mutation: true,
  }).then(() => undefined);
}

/** One voucher or gift as a ticket row: its place and photo, one quiet line,
 *  the signed amount, its status and when it happened (MESITA-6779). */
export type WalletLine = {
  id: string;
  place: string;
  placeId: string;
  photo: string | null;
  entryKey: string;
  line: string;
  amount: string;
  state: TicketStatus;
  at: string;
};

const BOUGHT = new Set(["prepay", "voucher"]);

type LineEntry = { id?: string | null; kind: string; amount_cents: number; at: string; pending: boolean; available_at?: string | null; purchase_id?: string | null; payment_id?: string | null; ticket_status?: string | null; voucher?: string | null };

/** When a held bonus turns spendable, in the guest's own clock (the web's
 *  landsWhen, MESITA-5229): "at 6:40 PM" today, "on Dec 2" later, "soon"
 *  when the read has no time or it has passed. */
export function landsWhen(at: string | null | undefined, now: Date = new Date()): string {
  const d = at ? new Date(at) : null;
  if (!d || Number.isNaN(d.getTime()) || d.getTime() <= now.getTime()) return i18n.t("tickets.lands.soon");
  if (d.toDateString() === now.toDateString()) return i18n.t("tickets.lands.at", { time: clock(d) });
  return i18n.t("tickets.lands.on", { date: day(d) });
}

type LineBalance = { place_id: string; place?: { id?: string | null; name?: string | null; photo?: string | null } | null; currency: string; entries: LineEntry[] };

/** One line per voucher bought, as the web's Tickets › Vouchers: its bonus
 *  folds into it (same purchase, else the same instant), a refund turns it
 *  Refunded, and a bonus with no purchase beside it is its own line. The
 *  amount is the whole credit the voucher gives; the line says what was paid
 *  and, while it is on hold, when the bonus lands. A won bid's credit and
 *  bonus (voucher `bid`) are left out: Tickets › Bids shows that bid once
 *  (MESITA-6769). */
export function voucherLines(balances: LineBalance[]): WalletLine[] {
  const out: WalletLine[] = [];
  for (const balance of balances) {
    const placeId = balance.place_id || balance.place?.id || "";
    const place = balance.place?.name ?? i18n.t("pay.code.aPlace");
    const cur = balance.currency;
    const shown = balance.entries.filter((e) => e.voucher !== "bid");
    const bonuses = shown.filter((e) => e.kind === "bonus");
    const used = new Set<LineEntry>();
    const line = (entry: LineEntry, index: number, words: string, amount: string, state: TicketStatus) => ({
      id: entry.id ?? `${placeId}-${entry.kind}-${entry.at}-${index}`,
      place,
      placeId,
      photo: balance.place?.photo ?? null,
      entryKey: entryKeyOf(entry),
      line: words,
      amount,
      state,
      at: entry.at,
    });
    shown.forEach((entry, index) => {
      if (!BOUGHT.has(entry.kind)) return;
      const bonus = bonuses.find(
        (x) => !used.has(x) && (entry.purchase_id && x.purchase_id ? x.purchase_id === entry.purchase_id : x.at === entry.at),
      );
      if (bonus) used.add(bonus);
      const refunded =
        !!entry.purchase_id &&
        balance.entries.some((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === entry.purchase_id);
      const paid = Math.abs(entry.amount_cents);
      const words = [
        i18n.t("tickets.row.paid", { amount: moneyLabel(paid, cur) }),
        bonus?.pending && !refunded ? i18n.t("tickets.row.bonusWhen", { when: landsWhen(bonus.available_at) }) : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const amount = refunded ? moneyLabel(paid, cur) : `+${moneyLabel(paid + (bonus?.amount_cents ?? 0), cur)}`;
      out.push(line(entry, index, words, amount, voucherStatus({ ticket_status: entry.ticket_status, refunded, pending: entry.pending, bonusPending: !!bonus?.pending })));
    });
    bonuses.forEach((entry, index) => {
      if (used.has(entry)) return;
      const words = entry.pending ? i18n.t("tickets.row.bonusWhen", { when: landsWhen(entry.available_at) }) : i18n.t("tickets.entry.bonus");
      out.push(line(entry, index, words, `+${moneyLabel(entry.amount_cents, cur)}`, voucherStatus({ ticket_status: entry.ticket_status, refunded: false, pending: false, bonusPending: entry.pending })));
    });
  }
  return out;
}

/** MESITA-6776: a purchase with no credit yet (still being confirmed, or it
 *  failed) has no ledger line, so the read lists it apart: one row each, the
 *  amount and its bonus, Processing or Failed as the server's catalog status
 *  says. Its purchase id opens its ticket (MESITA-6794). */
export function purchaseLines(purchases: WalletRead["purchases"]): WalletLine[] {
  return purchases.map((p) => ({
    id: p.purchase_id,
    place: p.place?.name ?? i18n.t("pay.code.aPlace"),
    placeId: p.place_id,
    photo: p.place?.photo ?? null,
    entryKey: p.purchase_id,
    line: [
      money(p.amount_cents, p.currency),
      p.bonus_cents > 0 ? i18n.t("tickets.row.bonusAmount", { amount: `+${money(p.bonus_cents, p.currency)}` }) : null,
    ]
      .filter(Boolean)
      .join(" · "),
    amount: moneyLabel(p.amount_cents, p.currency),
    state: statusFrom("voucher", p.ticket_status, () => "processing"),
    at: p.created_at,
  }));
}

/** Tickets › Vouchers, from the one wallet read: the purchases with no credit
 *  yet first (MESITA-6776), then one line per voucher credited. */
export function voucherTickets(answer: Pick<WalletRead, "balances" | "purchases">): WalletLine[] {
  return [...purchaseLines(answer.purchases ?? []), ...voucherLines(answer.balances)];
}

/** Tickets › Vouchers' Refund rows (MESITA-7097): one per closed place that
 *  owes the guest, from opened to paid. */
export function refundTickets(answer: Pick<WalletRead, "refunds">): WalletLine[] {
  return answer.refunds.map((r) => ({
    id: r.refund_id,
    place: r.place?.name ?? i18n.t("pay.code.aPlace"),
    placeId: r.place_id,
    photo: r.place?.photo ?? null,
    entryKey: r.refund_id,
    line: i18n.t("tickets.refund.line"),
    amount: moneyLabel(r.amount_cents, r.currency),
    state: statusFrom("refund", r.ticket_status, () => "waiting"),
    at: r.paid_at ?? r.created_at,
  }));
}

/** One row of Tickets › Gifts: the place, who it is with, the signed
 *  amount, and whether a Take back pill sits on it (a waiting gift the
 *  guest sent, the web's GiftTicketRow, MESITA-4324). */
export type GiftLine = WalletLine & { takeBack: boolean };

type GiftRow = WalletRead["gifts"][number];

/** Who the gift is with, from where the guest stands (the web's whoLine):
 *  "From Ana", "Waiting for a friend", "To Ana", or "Sent" with nobody. */
export function giftWho(g: Pick<GiftRow, "status" | "sender" | "recipient">): string {
  const sender = g.sender ?? { name: i18n.t("tickets.gift.someone"), you: false };
  if (!sender.you) return i18n.t("tickets.gift.fromName", { name: sender.name || i18n.t("tickets.gift.someone") });
  if (g.status === "open") return i18n.t("pay.send.waitingFriend");
  return g.recipient && g.status === "claimed" ? i18n.t("tickets.gift.toName", { name: g.recipient.name }) : i18n.t("tickets.gift.sent");
}

/** Tickets › Gifts, from the one wallet read (the web's GiftTickets,
 *  MESITA-6292): waiting gifts first, each part in the read's order; the
 *  line says who, and a received credit still on hold "Ready in 1 hr". */
export function giftTickets(answer: Pick<WalletRead, "gifts" | "balances">, now: number = Date.now()): GiftLine[] {
  const photos = new Map(answer.balances.map((b) => [b.place_id, b.place?.photo ?? null]));
  const ordered = [...answer.gifts.filter((g) => g.status === "open"), ...answer.gifts.filter((g) => g.status !== "open")];
  return ordered.map((gift) => {
    const holdAt = gift.entry?.kind === "gift_in" ? gift.entry.available_at : null;
    const hold = holdAt && Date.parse(holdAt) > now ? holdAt : null;
    const you = gift.sender?.you === true;
    const sign = gift.status !== "claimed" ? "" : you ? "−" : gift.recipient?.you ? "+" : "";
    return {
      id: gift.gift_id,
      place: gift.place?.name ?? i18n.t("pay.code.aPlace"),
      placeId: gift.place_id,
      photo: photos.get(gift.place_id) ?? null,
      at: gift.claimed_at ?? gift.taken_back_at ?? gift.created_at,
      entryKey: "",
      line: [giftWho(gift), hold ? i18n.t("tickets.gift.readyIn", { time: readyIn(hold, now) }) : null].filter(Boolean).join(" · "),
      amount: `${sign}${money(gift.amount_cents, gift.currency) ?? ""}`,
      takeBack: gift.status === "open" && you,
      state: giftStatus(gift),
    };
  });
}

/** How long until `iso`: "5 min", "1 hr", "3 days", in the phone's language (MESITA-5951, the web's gift-ticket.ts readyIn twin). */
export function readyIn(iso: string, now: number = Date.now()): string {
  const left = Math.max(Date.parse(iso) - now, 0);
  const hour = 3_600_000;
  if (left < hour) return i18n.t("tickets.minutes", { n: Math.max(Math.ceil(left / 60_000), 1) });
  if (left < 48 * hour) return i18n.t("tickets.hours", { n: Math.round(left / hour) });
  return i18n.t("tickets.days", { n: Math.round(left / (24 * hour)) });
}

export type InstagramChannel = { channel: "dm"; account: string; link: string } | { channel: "off" };

export function instagramChannel(signal?: AbortSignal): Promise<InstagramChannel> {
  return callEdge(
    "consumer-instagram-claim",
    { action: "channel" },
    z.object({ channel: z.enum(["dm", "off"]).catch("off"), account: z.string().optional(), link: z.string().optional() }),
    { signal },
  ).then((row) => (row.channel === "dm" && row.account && row.link ? { channel: "dm", account: row.account, link: row.link } : { channel: "off" }));
}

export type InstagramClaim = { code: string; handle: string; account: string; link: string };

export function startInstagramDm(): Promise<InstagramClaim> {
  return callEdge(
    "consumer-instagram-claim",
    { action: "start_dm" },
    z.object({ code: z.string(), handle: z.string().catch(""), account: z.string(), link: z.string().catch("") }),
    { mutation: true },
  );
}

export type InstagramDmStatus = {
  status: "pending" | "wrong_account" | "expired" | "none";
  handle: string | null;
  provedAt: string | null;
};

export function instagramDmStatus(signal?: AbortSignal): Promise<InstagramDmStatus> {
  return callEdge(
    "consumer-instagram-claim",
    { action: "dm_status" },
    z.object({
      status: z.enum(["pending", "wrong_account", "expired", "none"]).catch("none"),
      handle: z.string().nullish().catch(null),
      provedAt: z.string().nullish().catch(null),
    }),
    { signal },
  ).then((row) => ({ status: row.status, handle: row.handle ?? null, provedAt: row.provedAt ?? null }));
}

export function disconnectInstagram(): Promise<void> {
  return callEdge("consumer-instagram-claim", { action: "disconnect" }, z.object({}).passthrough(), { mutation: true }).then(() => undefined);
}

/** The VIP line under Instagram, in the guest's language (MESITA-5954). */
export function instagramVipLine(status: string | null, followers: number | null): string | null {
  const count =
    typeof followers === "number" ? `${i18n.t("me.instagram.vip.followers", { count: followers, n: followers.toLocaleString(guestTag()) })} ` : "";
  if (status === "eligible") return i18n.t("me.instagram.vip.eligible");
  if (status === "not_enough") return `${count}${i18n.t("me.instagram.vip.notEnough", { min: (5000).toLocaleString(guestTag()) })}`;
  if (status === "not_public") return `${count}${i18n.t("me.instagram.vip.notPublic")}`;
  if (status === "unconfirmed") return `${count}${i18n.t("me.instagram.vip.unconfirmed")}`;
  return null;
}

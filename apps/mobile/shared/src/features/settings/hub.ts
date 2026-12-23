import { z } from "zod";
import i18n from "@/lib/i18n/config";
import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { catalogStatus, type CatalogTicketStatus, statusFrom } from "@/lib/ticket-status";
import {
  giftTicketStatus,
  visitTicketStatus,
  voucherTicketStatus,
} from "@/generated/shared/lib/ticket-catalog";
import { consumerSchema, type Profile } from "@/features/auth";
import { type WalletBalance, type WalletEntry, type WalletRead } from "@/features/wallet";
import { callEdge } from "@/lib/edge";
import type { AppLanguage } from "@/lib/i18n/language";

/** Settings › Language (MESITA-5827): a catalog code, or null for Device
 *  language. The same value written again changes nothing. */
export function saveLanguage(locale: AppLanguage | null): Promise<Profile> {
  return callEdge("consumer-profile-update", { locale }, z.object({ consumer: consumerSchema }), { mutation: true }).then(
    (answer) => answer.consumer,
  );
}

export const money = (cents: number | null, currency: string) => (cents == null ? null : moneyLabel(cents, currency));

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

/** A visit is a ticket once money moved (the deleted web guest app's isTicketVisit,
 *  MESITA-3997): Completed, and signed when the guest paid it themselves;
 *  a waiter's bill still open too. A cancelled or expired bill, and the
 *  guest's own bill waiting for the signature, are not tickets. */
function isTicketVisit(v: { ticket_status?: string | null; state?: string | null; origin?: string | null; verified_at?: string | null }): boolean {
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

/** A voucher line's one status, from the catalog, the deleted web guest app's voucherStatus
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
 *  no gift for it (the deleted web guest app's LINE_AS_GIFT). */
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
    // Only a visit that is a ticket shows (the deleted web guest app's isTicketVisit, MESITA-6292).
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
      spent ? i18n.t("app.label.credits") : null,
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

/** Every wallet payment, one row each (the deleted web guest app's walletRows payments): a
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

/** Tickets › Visits (the deleted web guest app's MeLists, MESITA-6292): the visits, then every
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

export function setInstagramHandle(handle: string): Promise<void> {
  return callEdge("consumer-instagram-claim", { action: "set", handle }, z.object({ handle: z.string() }), {
    mutation: true,
  }).then(() => undefined);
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

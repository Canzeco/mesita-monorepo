import { z } from "zod";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { catalogStatus, statusFrom, type CatalogTicketStatus } from "@/lib/ticket-status";
import { giftTicketStatus, visitTicketStatus, voucherTicketStatus } from "@/generated/shared/lib/ticket-catalog";
import { consumerSchema, type Profile } from "@/features/auth";
import { callEdge } from "@/lib/edge";
import type { AppLanguage } from "@/lib/i18n/language";

export const FEEDBACK_MAX = 1000;

/** Words about the app itself. The server stores them. */
export function sendFeedback(note: string): Promise<void> {
  return callEdge("consumer-feedback-send", { note: note.trim() }, z.object({}), { mutation: true }).then(() => undefined);
}

/** Settings › Language (MESITA-5827): a catalog code, or null for Device
 *  language. The same value written again changes nothing. */
export function saveLanguage(locale: AppLanguage | null): Promise<Profile> {
  return callEdge("consumer-profile-update", { locale }, z.object({ consumer: consumerSchema }), { mutation: true }).then(
    (answer) => answer.consumer,
  );
}

export type Refund = { id: string; place: string; amount: string; when: string };

const money = (cents: number | null, currency: string) => (cents == null ? null : moneyLabel(cents, currency));

/** Money the server says went back to the card. */
export function listRefunds(signal?: AbortSignal): Promise<Refund[]> {
  return callEdge(
    "consumer-wallet-get",
    {},
    z.object({
      balances: z.array(z.object({
        place: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
        currency: z.string().catch("mxn"),
        entries: z.array(z.object({
          kind: z.string().catch(""),
          amount_cents: z.number().catch(0),
          at: z.string().catch(""),
          refunded_cents: z.number().nullish().catch(null),
        })).catch([]),
      })).catch([]),
    }),
    { signal },
  ).then((answer) => {
    const rows: Refund[] = [];
    for (const balance of answer.balances) {
      balance.entries.forEach((entry, index) => {
        if (entry.kind !== "reversal" && entry.kind !== "refund") return;
        const cents = entry.refunded_cents ?? Math.abs(entry.amount_cents);
        rows.push({
          id: `${balance.place?.name ?? "place"}-${entry.at}-${index}`,
          place: balance.place?.name ?? i18n.t("pay.code.aPlace"),
          amount: money(cents, balance.currency) ?? "",
          when: entry.at,
        });
      });
    }
    return rows;
  });
}

export type Ticket = { id: string; place: string; photo: string | null; mark: string; headline: string; amount: string | null; state: CatalogTicketStatus<"visit"> };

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
export function giftStatus(g: { status: string; ticket_status?: string | null }): TicketStatus {
  return statusFrom("gift", g.ticket_status, () => giftTicketStatus(g) ?? "sent");
}

export function listTickets(signal?: AbortSignal): Promise<Ticket[]> {
  return callEdge(
    "consumer-visits-list",
    {},
    z.object({
      visits: z
        .array(
          z.object({
            tab_id: z.string(),
            ticket_status: z.string().nullish().catch(null),
            state: z.string().nullish().catch(null),
            currency: z.string().catch("mxn"),
            bill_cents: z.number().nullish().catch(null),
            tip_cents: z.number().nullish().catch(null),
            place: z.object({
              name: z.string().nullish().catch(null),
              photo_url: z.string().nullish().catch(null),
            }).nullish().catch(null),
          }),
        )
        .catch([]),
    }),
    { signal },
  ).then((answer) =>
    answer.visits.map((row) => {
      const tip = row.tip_cents ?? 0;
      const total = row.bill_cents == null ? null : (row.bill_cents + tip);
      // Open and the label are one read of the catalog status (MESITA-5642):
      // a row is open exactly when it reads In progress.
      const state = visitStatus(row);
      const open = state.key === "in_progress";
      const mark = open ? state.label : "";
      return {
        id: row.tab_id,
        place: row.place?.name ?? i18n.t("pay.code.aPlace"),
        photo: row.place?.photo_url ?? null,
        mark,
        state,
        headline: total == null ? (open ? i18n.t("tickets.row.waitingBill") : "") : (money(total, row.currency) ?? ""),
        amount: money(row.bill_cents ?? null, row.currency),
      };
    }),
  );
}

export type SavedCard = { id: string; brand: string; last4: string; exp: string; inUse: boolean; expired: boolean };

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
            in_use: z.boolean().catch(false),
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
      inUse: card.in_use,
      expired: card.exp_month > 0 && card.exp_year > 0 && new Date(card.exp_year, card.exp_month, 0).getTime() < Date.now(),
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
  in_use: "me.methods.refusal.in_use",
  not_found: "me.methods.refusal.not_found",
  setup_failed: "me.methods.refusal.setup_failed",
  payments_unavailable: "me.methods.refusal.payments_unavailable",
  update_app: "me.methods.refusal.update_app",
  remove_failed: "me.methods.removeFailed",
};

/** The plan you are on. No price: the store builds sell nothing digital
 *  (MESITA-5870, MESITA-5885), so the app never reads what Mesita One costs. */
export type Plan = { name: string; used: number; cap: number };

export function getPlan(signal?: AbortSignal): Promise<Plan> {
  return callEdge(
    "consumer-plan-get",
    { light: true },
    z.object({
      plan: z.enum(["free", "premium"]).catch("free"),
      used: z.number().catch(0),
      cap: z.number().catch(0),
    }),
    { signal },
  ).then((row) => ({
    name: row.plan === "premium" ? "Mesita One" : "Free",
    used: row.used,
    cap: row.cap,
  }));
}

export function setInstagramHandle(handle: string): Promise<void> {
  return callEdge("consumer-instagram-claim", { action: "set", handle }, z.object({ handle: z.string() }), {
    mutation: true,
  }).then(() => undefined);
}

export type WalletLine = { id: string; place: string; placeId: string; entryKey: string; line: string; state: TicketStatus };

const BOUGHT = new Set(["prepay", "voucher"]);

type WalletEntry = { kind: string; amount_cents: number; at: string; pending: boolean; purchase_id?: string | null; payment_id?: string | null; ticket_status?: string | null };
type WalletBalance = { place_id: string; place?: { id?: string | null; name?: string | null } | null; currency: string; entries: WalletEntry[] };

/** One line per voucher bought, as the web's Tickets › Vouchers: its bonus
 *  folds into it (same purchase, else the same instant), a refund turns it
 *  Refunded, and a bonus with no purchase beside it is its own line. */
export function voucherLines(balances: WalletBalance[]): WalletLine[] {
  const out: WalletLine[] = [];
  for (const balance of balances) {
    const placeId = balance.place_id || balance.place?.id || "";
    const place = balance.place?.name ?? i18n.t("pay.code.aPlace");
    const cur = balance.currency;
    const bonuses = balance.entries.filter((e) => e.kind === "bonus");
    const used = new Set<WalletEntry>();
    const line = (entry: WalletEntry, index: number, words: string, state: TicketStatus) => ({
      id: `${placeId}-${entry.kind}-${entry.at}-${index}`,
      place,
      placeId,
      entryKey: `${entry.kind}.${Date.parse(entry.at)}`,
      line: words,
      state,
    });
    balance.entries.forEach((entry, index) => {
      if (!BOUGHT.has(entry.kind)) return;
      const bonus = bonuses.find(
        (x) => !used.has(x) && (entry.purchase_id && x.purchase_id ? x.purchase_id === entry.purchase_id : x.at === entry.at),
      );
      if (bonus) used.add(bonus);
      const refunded =
        !!entry.purchase_id &&
        balance.entries.some((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === entry.purchase_id);
      const words = [money(Math.abs(entry.amount_cents), cur), bonus ? `+${money(bonus.amount_cents, cur)} bonus` : null]
        .filter(Boolean)
        .join(" · ");
      out.push(line(entry, index, words, voucherStatus({ ticket_status: entry.ticket_status, refunded, pending: entry.pending, bonusPending: !!bonus?.pending })));
    });
    bonuses.forEach((entry, index) => {
      if (used.has(entry)) return;
      const words = [money(entry.amount_cents, cur), i18n.t("tickets.entry.bonus")].join(" · ");
      out.push(line(entry, index, words, voucherStatus({ ticket_status: entry.ticket_status, refunded: false, pending: false, bonusPending: entry.pending })));
    });
  }
  return out;
}

export function listVoucherTickets(signal?: AbortSignal): Promise<WalletLine[]> {
  return walletLines(signal).then((rows) => rows.vouchers);
}

export function listGiftTickets(signal?: AbortSignal): Promise<WalletLine[]> {
  return walletLines(signal).then((rows) => rows.gifts);
}

function walletLines(signal?: AbortSignal): Promise<{ vouchers: WalletLine[]; gifts: WalletLine[] }> {
  return callEdge(
    "consumer-wallet-get",
    {},
    z.object({
      balances: z.array(z.object({
        place_id: z.string().catch(""),
        place: z.object({ id: z.string().nullish().catch(null), name: z.string().nullish().catch(null) }).nullish().catch(null),
        currency: z.string().catch("mxn"),
        entries: z.array(z.object({
          kind: z.string().catch(""),
          amount_cents: z.number().catch(0),
          at: z.string().catch(""),
          pending: z.boolean().catch(false),
          purchase_id: z.string().nullish().catch(null),
          payment_id: z.string().nullish().catch(null),
          ticket_status: z.string().nullish().catch(null),
        })).catch([]),
      })).catch([]),
      gifts: z.array(z.object({
        gift_id: z.string(),
        amount_cents: z.number().catch(0),
        currency: z.string().catch("mxn"),
        status: z.string().catch(""),
        ticket_status: z.string().nullish().catch(null),
        role: z.string().catch(""),
        place: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
        sender: z.object({ name: z.string().catch("") }).catch({ name: "" }),
      })).catch([]),
    }),
    { signal },
  ).then((answer) => {
    const vouchers = voucherLines(answer.balances);
    const gifts = answer.gifts.map((gift) => ({
      id: gift.gift_id,
      place: gift.place?.name ?? i18n.t("pay.code.aPlace"),
      placeId: "",
      entryKey: "",
      line: [gift.role === "sender" ? "Sent" : i18n.t("tickets.gift.fromName", { name: gift.sender.name }), money(gift.amount_cents, gift.currency) ?? ""].filter(Boolean).join(" · "),
      state: giftStatus(gift),
    }));
    return { vouchers, gifts };
  });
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

export function startInstagramDm(vipCheck: boolean): Promise<InstagramClaim> {
  return callEdge(
    "consumer-instagram-claim",
    { action: "start_dm", vipCheck },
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

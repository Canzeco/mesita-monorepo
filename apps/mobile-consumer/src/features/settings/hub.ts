import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { callEdge } from "@/lib/edge";

export const FEEDBACK_MAX = 1000;

/** Words about the app itself. The server stores them. */
export function sendFeedback(note: string): Promise<void> {
  return callEdge("consumer-web-send-feedback", { note: note.trim() }, z.object({}), { mutation: true }).then(() => undefined);
}

export type Refund = { id: string; place: string; amount: string; when: string };

const money = (cents: number | null, currency: string) => (cents == null ? null : moneyLabel(cents, currency));

/** Money the server says went back to the card. */
export function listRefunds(signal?: AbortSignal): Promise<Refund[]> {
  return callEdge(
    "consumer-web-get-wallet",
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
          place: balance.place?.name ?? "A Mesita place",
          amount: money(cents, balance.currency) ?? "",
          when: entry.at,
        });
      });
    }
    return rows;
  });
}

export type Ticket = { id: string; place: string; photo: string | null; status: string; mark: string; headline: string; amount: string | null; state: TicketStatus };

/** A visit's one status (MESITA-5279), the web's VISIT_PILL. */
export function visitStatus(status: string): TicketStatus {
  if (status === "waiting_bill") return { label: "Open", tone: "amber" };
  if (status === "billed") return { label: "Billed", tone: "amber" };
  if (status === "paying") return { label: "Paying", tone: "amber" };
  return { label: "Paid", tone: "green" };
}

/** A voucher line's one status, the web's (ticket-rows.ts walletRows):
 *  refunded, its card still going through, its bonus still landing, or
 *  credit to spend. */
export function voucherStatus(v: { refunded: boolean; pending: boolean; bonusPending: boolean }): TicketStatus {
  if (v.refunded) return { label: "Refunded", tone: "grey" };
  if (v.pending) return { label: "Pending", tone: "amber" };
  if (v.bonusPending) return { label: "Bonus pending", tone: "blue" };
  return { label: "Available", tone: "green" };
}

/** A gift's one status: Waiting · Taken · Taken back. */
export function giftStatus(status: string): TicketStatus {
  if (status === "open") return { label: "Waiting", tone: "amber" };
  if (status === "taken_back") return { label: "Taken back", tone: "grey" };
  return { label: "Taken", tone: "green" };
}

export function listTickets(signal?: AbortSignal): Promise<Ticket[]> {
  return callEdge(
    "consumer-web-list-visits",
    {},
    z.object({
      visits: z
        .array(
          z.object({
            tab_id: z.string(),
            status: z.string().catch(""),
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
      const open = row.status === "waiting_bill" || row.status === "billed" || row.status === "paying";
      const mark = row.status === "waiting_bill" ? "Open" : row.status === "billed" ? "Billed" : row.status === "paying" ? "Paying" : "";
      return {
        id: row.tab_id,
        place: row.place?.name ?? "A Mesita place",
        photo: row.place?.photo_url ?? null,
        status: row.status,
        mark,
        state: visitStatus(row.status),
        headline: total == null ? (open ? "Waiting for the bill" : "") : (money(total, row.currency) ?? ""),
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

/** How many cards a guest may save (the web's MAX_SAVED_CARDS, MESITA-4590). */
export const MAX_SAVED_CARDS = 3;

export function listCards(signal?: AbortSignal): Promise<{ cards: SavedCard[]; testMode: boolean; payMethod: PayMethod | null }> {
  return callEdge(
    "consumer-web-list-cards",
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
  return callEdge("consumer-web-remove-card", { payment_method_id: id }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** Save the default way to pay (consumer-web-set-pay-method, MESITA-4502). */
export function setPayMethod(payMethod: PayMethod): Promise<void> {
  return callEdge("consumer-web-set-pay-method", { pay_method: payMethod }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** A SetupIntent for one new card (the web's apiStartCardSetup, MESITA-4065):
 *  the add-card screen confirms it with Stripe's native CardField. Refusals
 *  arrive as EdgeError with a code from CARD_REFUSAL (too_many, setup_failed,
 *  payments_unavailable, update_app). */
export function startCardSetup(): Promise<{ clientSecret: string; publishableKey: string; testMode: boolean }> {
  return callEdge(
    "consumer-web-add-card",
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
export const CARD_REFUSAL: Record<string, string> = {
  sign_in: "Sign in to save a card.",
  too_many: "You can save up to 3 cards. Remove one to add another.",
  in_use: "This card pays your Premier plan. Change it there first.",
  not_found: "That card is already gone.",
  setup_failed: "Couldn't open the card form. Try again.",
  payments_unavailable: "Cards aren't available right now.",
  update_app: "Reload Mesita to add a card.",
  remove_failed: "Couldn't remove the card. Try again.",
};

export type Plan = { name: string; used: number; cap: number; price: string };

export function getPlan(signal?: AbortSignal): Promise<Plan> {
  return callEdge(
    "consumer-web-get-plan",
    { light: true },
    z.object({
      plan: z.enum(["free", "premium"]).catch("free"),
      used: z.number().catch(0),
      cap: z.number().catch(0),
      price_cents: z.number().catch(0),
      currency: z.string().catch("usd"),
    }),
    { signal },
  ).then((row) => ({
    name: row.plan === "premium" ? "Mesita One" : "Free",
    used: row.used,
    cap: row.cap,
    // A plan price, not an amount: the web's dollars() (me/plan-words.ts) prints
    // whole dollars ("$3 USD a month"), never moneyLabel's cents.
    price: row.price_cents % 100 === 0 ? `$${row.price_cents / 100}` : `$${(row.price_cents / 100).toFixed(2)}`,
  }));
}

export function setInstagramHandle(handle: string): Promise<void> {
  return callEdge("consumer-web-claim-instagram", { action: "set", handle }, z.object({ handle: z.string() }), {
    mutation: true,
  }).then(() => undefined);
}

export type WalletLine = { id: string; place: string; placeId: string; entryKey: string; line: string; state: TicketStatus };

const BOUGHT = new Set(["prepay", "voucher"]);

type WalletEntry = { kind: string; amount_cents: number; at: string; pending: boolean; purchase_id?: string | null; payment_id?: string | null };
type WalletBalance = { place_id: string; place?: { id?: string | null; name?: string | null } | null; currency: string; entries: WalletEntry[] };

/** One line per voucher bought, as the web's Tickets › Vouchers: its bonus
 *  folds into it (same purchase, else the same instant), a refund turns it
 *  Refunded, and a bonus with no purchase beside it is its own line. */
export function voucherLines(balances: WalletBalance[]): WalletLine[] {
  const out: WalletLine[] = [];
  for (const balance of balances) {
    const placeId = balance.place_id || balance.place?.id || "";
    const place = balance.place?.name ?? "A Mesita place";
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
      out.push(line(entry, index, words, voucherStatus({ refunded, pending: entry.pending, bonusPending: !!bonus?.pending })));
    });
    bonuses.forEach((entry, index) => {
      if (used.has(entry)) return;
      const words = [money(entry.amount_cents, cur), "Bonus"].join(" · ");
      out.push(line(entry, index, words, voucherStatus({ refunded: false, pending: false, bonusPending: entry.pending })));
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
    "consumer-web-get-wallet",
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
        })).catch([]),
      })).catch([]),
      gifts: z.array(z.object({
        gift_id: z.string(),
        amount_cents: z.number().catch(0),
        currency: z.string().catch("mxn"),
        status: z.string().catch(""),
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
      place: gift.place?.name ?? "A Mesita place",
      placeId: "",
      entryKey: "",
      line: [gift.role === "sender" ? "Sent" : `From ${gift.sender.name}`, money(gift.amount_cents, gift.currency) ?? ""].filter(Boolean).join(" · "),
      state: giftStatus(gift.status),
    }));
    return { vouchers, gifts };
  });
}

export type InstagramChannel = { channel: "dm"; account: string; link: string } | { channel: "off" };

export function instagramChannel(signal?: AbortSignal): Promise<InstagramChannel> {
  return callEdge(
    "consumer-web-claim-instagram",
    { action: "channel" },
    z.object({ channel: z.enum(["dm", "off"]).catch("off"), account: z.string().optional(), link: z.string().optional() }),
    { signal },
  ).then((row) => (row.channel === "dm" && row.account && row.link ? { channel: "dm", account: row.account, link: row.link } : { channel: "off" }));
}

export type InstagramClaim = { code: string; handle: string; account: string; link: string };

export function startInstagramDm(vipCheck: boolean): Promise<InstagramClaim> {
  return callEdge(
    "consumer-web-claim-instagram",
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
    "consumer-web-claim-instagram",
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
  return callEdge("consumer-web-claim-instagram", { action: "disconnect" }, z.object({}).passthrough(), { mutation: true }).then(() => undefined);
}

export function instagramVipLine(status: string | null, followers: number | null): string | null {
  const count = typeof followers === "number" ? `${followers.toLocaleString("en-US")} followers. ` : "";
  if (status === "eligible") return "Your Instagram made you VIP.";
  if (status === "not_enough") return `${count}VIP needs more than 5,000.`;
  if (status === "not_public") return `${count}Your account is private; VIP needs a public one.`;
  if (status === "unconfirmed") return `${count}Instagram didn't confirm your account is public.`;
  return null;
}

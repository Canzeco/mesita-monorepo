import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { voucherParts } from "@/generated/shared/lib/offers";
import { checkoutCopyFrom } from "@/generated/shared/lib/credits-help";
import type { TicketStatus } from "@/components/status-box";
import { callEdge } from "@/lib/edge";
import { catalogStatus } from "@/lib/ticket-status";

import { creditEntryStatus } from "./hub";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

const entrySchema = z.object({
  kind: z.string().catch(""),
  amount_cents: z.number().catch(0),
  at: z.string().catch(""),
  pending: z.boolean().catch(false),
  available_at: z.string().nullish().catch(null),
  purchase_id: z.string().nullish().catch(null),
  payment_id: z.string().nullish().catch(null),
  gift_id: z.string().nullish().catch(null),
  ticket_status: z.string().nullish().catch(null),
  refunded_cents: z.number().nullish().catch(null),
  reason: z.string().nullish().catch(null),
});

type Entry = z.infer<typeof entrySchema>;

const BOUGHT = new Set(["prepay", "voucher"]);

// The names that stay English (product and status words, Genesis L2) and the
// ones that explain, read from the catalog in the guest's language
// (MESITA-5954): the web's entryLabel.
const WORD: Record<string, string> = {
  voucher: "Voucher",
  cashback: "Cashback",
  spend: "Paid",
  gift_back: "Taken back",
};

const LABEL_KEY: Record<string, string> = {
  prepay: "tickets.entry.prepay",
  bonus: "tickets.entry.bonus",
  story: "tickets.entry.story",
  reversal: "tickets.entry.refund",
  refund: "tickets.entry.refund",
  gift_out: "tickets.entry.giftOut",
  gift_in: "tickets.entry.giftIn",
};

export type Credit = {
  place: string;
  placeId: string;
  headline: string;
  /** The line's one status, from the catalog (MESITA-5580): the box its row wears. */
  state: TicketStatus;
  /** Credit still on hold: the day it turns spendable, else null. */
  hold: string | null;
  when: string;
  note: string | null;
  testMode: boolean;
  bought: string | null;
  bonus: string | null;
  totalCredit: string | null;
  type: string | null;
  refund: string | null;
  refundWhen: string | null;
  available: string;
  pending: string | null;
  spendable: string;
  purchase: string | null;
  canPay: boolean;
  canGift: boolean;
  /** THE TWO PARTS (MESITA-5602), the web ticket's: what was paid, available
   *  at once, and the bonus with its release time, from the shared rule. Null
   *  when the purchase came with no bonus or was refunded. */
  parts: ReturnType<typeof voucherParts>;
  /** NOT REFUNDABLE, INVOICE FROM THE PLACE (MESITA-5655), the web ticket's:
   *  a purchase's ticket prints the wallet read's checkout_copy in the
   *  guest's language (checkoutLines); `copy` undefined (an older server)
   *  prints the defaults. Null on every other line. */
  legal: { copy: ReturnType<typeof checkoutCopyFrom> } | null;
  refundCard: {
    bought: { when: string; value: string } | null;
    refundedOn: string;
    amount: string;
    taken: string | null;
    original: { when: string; value: string } | null;
    purchase: string;
  } | null;
};

function dated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(guestTag(), { month: "short", day: "numeric", year: "numeric" });
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const tag = guestTag();
  const day = date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
}

function labelOf(entry: Entry): string {
  if (entry.kind === "reversal") {
    if (entry.purchase_id) return i18n.t("tickets.entry.purchaseRefunded");
    if (entry.payment_id) return i18n.t("tickets.credit.takenBack");
    return i18n.t("tickets.entry.refund");
  }
  const key = LABEL_KEY[entry.kind];
  return key ? i18n.t(key) : (WORD[entry.kind] ?? entry.kind);
}

/** One credit line, the same wallet read the web ticket uses. */
export function getCredit(placeId: string, entryKey: string, signal?: AbortSignal, now: number = Date.now()): Promise<Credit | null> {
  return callEdge(
    "consumer-wallet-get",
    {},
    z.object({
      test_mode: z.boolean().catch(false),
      can_send: z.boolean().catch(false),
      // MESITA-5655: the two legal lines, checked by checkoutCopyFrom.
      checkout_copy: z.unknown(),
      balances: z.array(z.object({
        place_id: z.string().catch(""),
        currency: z.string().catch("mxn"),
        available_cents: z.number().catch(0),
        pending_cents: z.number().catch(0),
        spendable_cents: z.number().catch(0),
        place: z.object({ name: z.string().nullish().catch(null), timezone: z.string().nullish().catch(null) }).nullish().catch(null),
        entries: z.array(entrySchema).catch([]),
      })).catch([]),
      gifts: z.array(z.object({
        gift_id: z.string(),
        status: z.string().catch(""),
        ticket_status: z.string().nullish().catch(null),
      })).catch([]),
    }),
    { signal },
  ).then((wallet) => {
    const [kind, ms] = entryKey.split(".");
    const balance = wallet.balances.find((row) => row.place_id === placeId);
    const entry = balance?.entries
      .filter((row) => row.kind === kind && String(Date.parse(row.at)) === ms)
      .sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents))[0];
    if (!balance || !entry) return null;
    const currency = balance.currency;
    if (entry.kind === "reversal" && entry.purchase_id && !entry.payment_id) {
      const pid = entry.purchase_id;
      const reversals = balance.entries
        .filter((row) => row.kind === "reversal" && !row.payment_id && row.purchase_id === pid)
        .sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents));
      const refund = reversals[0] ?? entry;
      const refunded = reversals.find((row) => row.refunded_cents != null)?.refunded_cents ?? Math.abs(reversals.reduce((n, row) => n + row.amount_cents, 0));
      const taken = reversals.reduce((n, row) => n + Math.abs(row.amount_cents), 0);
      const original = balance.entries.find((row) => BOUGHT.has(row.kind) && row.purchase_id === pid);
      const place = balance.place?.name ?? i18n.t("pay.code.aPlace");
      return {
        place,
        placeId,
        headline: moneyLabel(refunded, currency),
        state: catalogStatus("voucher", "refunded"),
        hold: null,
        when: when(refund.at),
        note: i18n.t("tickets.credit.refundedToCard"),
        testMode: wallet.test_mode,
        bought: null,
        bonus: null,
        totalCredit: null,
        type: null,
        refund: null,
        refundWhen: null,
        available: moneyLabel(balance.available_cents, currency),
        pending: null,
        spendable: moneyLabel(balance.spendable_cents, currency),
        purchase: pid.slice(0, 8).toUpperCase(),
        canPay: false,
        canGift: false,
        parts: null,
        legal: null,
        refundCard: {
          bought: original ? { when: when(original.at), value: moneyLabel(Math.abs(original.amount_cents), currency) } : null,
          refundedOn: when(refund.at),
          amount: moneyLabel(refunded, currency),
          taken: taken !== refunded ? moneyLabel(taken, currency) : null,
          original: original ? { when: when(original.at), value: moneyLabel(Math.abs(original.amount_cents), currency) } : null,
          purchase: pid.slice(0, 8).toUpperCase(),
        },
      };
    }
    const amount = Math.abs(entry.amount_cents);
    const bought = BOUGHT.has(entry.kind);
    const bonus = bought
      ? balance.entries.find((row) => row.kind === "bonus" && (entry.purchase_id ? row.purchase_id === entry.purchase_id : row.at === entry.at))
      : undefined;
    const refund = bought && entry.purchase_id
      ? balance.entries
          .filter((row) => row.kind === "reversal" && row.purchase_id === entry.purchase_id)
          .sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents))[0]
      : undefined;
    const out = entry.kind === "gift_out" || entry.kind === "reversal";
    const received = entry.kind === "gift_in";
    const given = entry.kind === "gift_out" || entry.kind === "gift_back";
    const place = balance.place?.name ?? i18n.t("pay.code.aPlace");
    const headline = out
      ? `−${moneyLabel(amount, currency)}`
      : (bought && !refund) || entry.kind === "bonus" || entry.kind === "gift_in"
        ? `+${moneyLabel(amount, currency)}`
        : moneyLabel(amount, currency);
    const note = received
      ? i18n.t("tickets.credit.friendSent", { place })
      : given
        ? entry.kind === "gift_back"
          ? i18n.t("tickets.credit.tookBack", { amount: moneyLabel(amount, currency), place })
          : i18n.t("tickets.credit.youSent", { amount: moneyLabel(amount, currency), place })
        : null;
    return {
      place,
      placeId,
      headline,
      state: creditEntryStatus(entry, {
        gift: entry.gift_id ? wallet.gifts.find((row) => row.gift_id === entry.gift_id) ?? null : null,
        refunded: refund !== undefined,
        bonusPending: bonus?.pending === true,
      }),
      // The bonus step says when a bonus lands; any other credit on hold
      // says its day here, a fact beside the status, never in it.
      hold: entry.pending && entry.available_at && !refund && !(bought && bonus) ? dated(entry.available_at) : null,
      when: when(entry.at),
      note,
      testMode: wallet.test_mode,
      bought: bought ? moneyLabel(amount, currency) : null,
      bonus: bonus ? `+${moneyLabel(bonus.amount_cents, currency)}` : null,
      totalCredit: bought && bonus ? moneyLabel(amount + bonus.amount_cents, currency) : null,
      type: bought || received || given ? null : labelOf(entry),
      refund: refund ? moneyLabel(refund.refunded_cents ?? Math.abs(refund.amount_cents), currency) : null,
      refundWhen: refund ? when(refund.at) : null,
      available: moneyLabel(balance.available_cents, currency),
      pending: balance.pending_cents > 0 ? moneyLabel(balance.pending_cents, currency) : null,
      spendable: moneyLabel(balance.spendable_cents, currency),
      purchase: entry.purchase_id ? entry.purchase_id.slice(0, 8).toUpperCase() : null,
      canPay: !given && balance.spendable_cents > 0,
      canGift: wallet.can_send && balance.spendable_cents > 0,
      parts: bought && bonus && !refund
        ? voucherParts(
            {
              paidCents: amount,
              paidPending: entry.pending,
              bonusCents: bonus.amount_cents,
              bonusPending: bonus.pending,
              bonusAt: bonus.available_at,
              currency,
            },
            { timeZone: balance.place?.timezone ?? null, now: new Date(now) },
          )
        : null,
      legal: bought && !refund ? { copy: checkoutCopyFrom(wallet.checkout_copy) } : null,
      refundCard: null,
    };
  });
}

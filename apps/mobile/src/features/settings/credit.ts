import type { TicketEvent } from "@/components/happened";
import type { TicketStatus } from "@/components/status-box";
import { paidWithLabel } from "@/features/pay";
import type { WalletBalance, WalletEntry, WalletPurchase, WalletRead } from "@/features/wallet";
import { checkoutCopyFrom } from "@/generated/shared/lib/credits-help";
import { clockTime, moneyLabel } from "@/generated/shared/lib/money";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";
import { catalogStatus, statusFrom } from "@/lib/ticket-status";

import { creditEntryStatus, landsWhen } from "./hub";

// ONE PURCHASE, ONE TICKET (MESITA-6794): what was paid, its bonus and its
// refund are three lines of the wallet and one Voucher ticket, whichever of
// them the guest tapped. A purchase with no credit yet (Processing, Failed)
// is the same ticket, named by its purchase id. Every amount and time is the
// wallet read's; what the read does not say is not on the ticket.

const BOUGHT = new Set(["prepay", "voucher"]);
const GIFT_KINDS = new Set(["gift_out", "gift_in", "gift_back"]);

// The names that stay English (product and status words, Genesis L2) and the
// ones that explain, read from the catalog in the guest's language
// (MESITA-5954): the web's entryLabel.
const WORD: Record<string, string> = { cashback: "Cashback", spend: "Paid", gift_back: "Taken back" };

const LABEL_KEY: Record<string, string> = {
  bonus: "tickets.entry.bonus",
  story: "tickets.entry.story",
  refund: "tickets.entry.refund",
  gift_out: "tickets.entry.giftOut",
  gift_in: "tickets.entry.giftIn",
};

export type CreditFact = { label: string; value: string; sub?: string | null; strong?: boolean };

export type Credit = {
  title: "Voucher" | "Bid" | "Credits";
  place: string;
  placeId: string;
  /** The place's own page (null: the place left). */
  placeLinkId: string | null;
  state: TicketStatus;
  /** What the ticket offers next: a voucher by its status, else a plain line. */
  kind: "processing" | "ready" | "failed" | "disputed" | "refunded" | "line";
  steps: { names: string[]; at: number } | null;
  big: string;
  lines: string[];
  facts: CreditFact[];
  events: TicketEvent[];
  testMode: boolean;
  /** The whole purchase id, for its copy button (MESITA-6292). */
  purchaseId: string | null;
  /** The credit at the place now; null when the read holds no card there. */
  here: { spendable: string; pending: string | null; available: string | null } | null;
  /** A gift line whose gift the read holds is that gift's page
   *  (MESITA-4066): the ticket forwards there. */
  giftId: string | null;
  canPay: boolean;
  canGift: boolean;
  /** NOT REFUNDABLE, INVOICE FROM THE PLACE (MESITA-5655): a purchase's
   *  ticket prints the wallet read's checkout_copy; `copy` undefined (an
   *  older server) prints the defaults. Null on every other line. */
  legal: { copy: ReturnType<typeof checkoutCopyFrom> } | null;
};

const at = (iso: string | null | undefined): string | null => (iso ? clockTime(iso, undefined, guestTag()) || null : null);

/** The line a /me/credit link names: its ledger id, else (a link made
 *  before MESITA-5989) its kind and millisecond, the biggest on a tie; else
 *  the purchase whose id it is. */
function findEntry(entries: WalletEntry[], key: string): WalletEntry | undefined {
  const byId = entries.find((row) => row.id && row.id === key);
  if (byId) return byId;
  const ofPurchase = entries.filter((row) => row.purchase_id === key);
  if (ofPurchase.length > 0) return ofPurchase.find((row) => BOUGHT.has(row.kind)) ?? ofPurchase[0];
  const [kind, ms] = key.split(".");
  if (!ms) return undefined;
  // The web's key is `<kind>.<id>` when the entry has an id (a web link).
  const byKindId = entries.find((row) => row.kind === kind && row.id === ms);
  if (byKindId) return byKindId;
  return entries
    .filter((row) => row.kind === kind && String(Date.parse(row.at)) === ms)
    .sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents))[0];
}

/** "20%": what the bonus is of what was paid, both the server's. */
function share(bonusCents: number, paidCents: number): string {
  return paidCents > 0 ? `${Math.round((bonusCents / paidCents) * 100)}%` : "";
}

/** One credit ticket, from the one wallet read. */
export function creditFrom(wallet: WalletRead, placeId: string, entryKey: string, now: number = Date.now()): Credit | null {
  const balance = wallet.balances.find((row) => row.place_id === placeId);
  const entry = balance ? findEntry(balance.entries, entryKey) : undefined;
  if (!balance || !entry) {
    const purchase = wallet.purchases.find((row) => row.purchase_id === entryKey);
    return purchase ? waiting(wallet, purchase, balance) : null;
  }
  const bought = BOUGHT.has(entry.kind)
    ? entry
    : entry.purchase_id && !entry.payment_id
      ? balance.entries.find((row) => BOUGHT.has(row.kind) && row.purchase_id === entry.purchase_id)
      : entry.kind === "bonus"
        ? balance.entries.find((row) => BOUGHT.has(row.kind) && !row.purchase_id && row.at === entry.at)
        : undefined;
  if (bought) return voucher(wallet, balance, bought, now);
  if (entry.kind === "reversal" && entry.purchase_id && !entry.payment_id) return voucher(wallet, balance, null, now, entry.purchase_id);
  return line(wallet, balance, entry, now);
}

function base(wallet: WalletRead, balance: WalletBalance) {
  const cur = balance.currency;
  return {
    place: balance.place?.name ?? i18n.t("pay.code.aPlace"),
    placeId: balance.place_id,
    placeLinkId: balance.place?.id || null,
    testMode: wallet.test_mode,
    here: {
      spendable: moneyLabel(balance.spendable_cents, cur),
      pending: balance.pending_cents > 0 ? moneyLabel(balance.pending_cents, cur) : null,
      available: balance.available_cents !== balance.spendable_cents ? moneyLabel(balance.available_cents, cur) : null,
    },
    canPay: balance.spendable_cents > 0,
    canGift: wallet.can_send && balance.spendable_cents > 0,
  };
}

/** The purchase, whole. `bought` is null when the read holds only its refund. */
function voucher(wallet: WalletRead, balance: WalletBalance, bought: WalletEntry | null, now: number, refundOf?: string): Credit {
  const t = i18n.t.bind(i18n);
  const cur = balance.currency;
  const pid = bought?.purchase_id ?? refundOf ?? null;
  const bonus = bought
    ? balance.entries.find((row) => row.kind === "bonus" && (pid ? row.purchase_id === pid : row.at === bought.at))
    : undefined;
  const reversals = pid ? balance.entries.filter((row) => row.kind === "reversal" && !row.payment_id && row.purchase_id === pid) : [];
  const refund = [...reversals].sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents))[0];
  const taken = reversals.reduce((sum, row) => sum + Math.abs(row.amount_cents), 0);
  const refunded = reversals.find((row) => row.refunded_cents != null)?.refunded_cents ?? taken;
  const paid = bought ? Math.abs(bought.amount_cents) : 0;
  const extra = bonus ? bonus.amount_cents : 0;
  const state = refund
    ? catalogStatus("voucher", "refunded")
    : statusFrom("voucher", bought?.ticket_status, () => (bought?.pending ? "processing" : bonus?.pending ? "paid_bonus_pending" : "completed"));
  const landed = bonus ? !bonus.pending : false;
  const reached = [t("tickets.visit.partCard"), "Paid"];
  const kind = state.key === "paid_bonus_pending" || state.key === "completed" ? "ready" : state.key;
  const steps =
    kind === "processing"
      ? { names: [...reached, ...(bonus ? [t("tickets.look.bonusReady")] : [])], at: 1 }
      : kind === "ready"
        ? { names: [...reached, ...(bonus ? [t("tickets.look.bonusReady")] : [])], at: landed ? 3 : 2 }
        : kind === "failed"
          ? { names: [reached[0], state.label], at: 2 }
          : { names: [...reached, ...(landed ? [t("tickets.look.bonusReady")] : []), state.label], at: landed ? 4 : 3 };
  const done = kind === "ready" && !bonus?.pending;
  const lines =
    kind === "processing"
      ? [t("tickets.look.bankConfirming")]
      : kind === "failed"
        ? [t("tickets.look.failedLine")]
        : kind === "refunded"
          ? [t("tickets.credit.refundedToCard")]
          : kind === "disputed"
            ? [t("bids.ended.disputedLine")]
            : done
              ? [t("tickets.look.allReady")]
              : [t("tickets.look.readyMore", { amount: moneyLabel(extra, cur), when: landsWhen(bonus?.available_at, new Date(now)) })];
  // The card Stripe charged (MESITA-6798); a refund's line says it too.
  const card = paidWithLabel((bought ?? refund)?.paid_with);
  const facts: CreditFact[] = [
    ...(bought ? [{ label: t("tickets.visit.youPaid"), value: moneyLabel(paid, cur) }] : []),
    ...(card ? [{ label: t("tickets.look.paidWith"), value: card }] : []),
    ...(bonus && kind !== "refunded" ? [{ label: t("tickets.look.bonusPct", { pct: share(extra, paid) }), value: moneyLabel(extra, cur) }] : []),
    ...(bought && kind !== "refunded" ? [{ label: t("tickets.look.yourCredits"), value: moneyLabel(paid + extra, cur), strong: true }] : []),
    ...(refund
      ? [
          { label: t("tickets.look.toCard"), value: moneyLabel(refunded, cur), strong: true },
          { label: t("tickets.credit.takenBack"), value: moneyLabel(taken, cur) },
        ]
      : []),
  ];
  const events: TicketEvent[] = [
    ...(bought ? [{ what: t("tickets.look.bought"), when: at(bought.at) }] : []),
    ...(bonus && (landed || kind === "ready" || kind === "processing")
      ? [{ what: t("tickets.look.bonusReady"), when: at(bonus.available_at) ?? (landed ? null : t("tickets.lands.soon")), state: landed ? ("done" as const) : ("next" as const) }]
      : []),
    ...(refund ? [{ what: "Refunded", when: at(refund.at) }] : []),
    ...(kind === "disputed"
      ? [
          { what: t("tickets.look.disputeOpened"), state: "bad" as const },
          { what: t("tickets.look.bankDecides"), when: t("tickets.look.waiting"), state: "next" as const },
        ]
      : []),
  ];
  return {
    ...base(wallet, balance),
    title: bought?.voucher === "bid" ? "Bid" : "Voucher",
    state,
    kind,
    steps,
    big: moneyLabel(kind === "refunded" && refund ? refunded : done ? paid + extra : paid, cur),
    lines,
    facts,
    events,
    purchaseId: pid,
    giftId: null,
    legal: bought && !refund ? { copy: checkoutCopyFrom(wallet.checkout_copy) } : null,
  };
}

/** A purchase with no credit yet (MESITA-6776): the bank is still confirming
 *  it, or it did not go through. */
function waiting(wallet: WalletRead, purchase: WalletPurchase, balance: WalletBalance | undefined): Credit {
  const t = i18n.t.bind(i18n);
  const cur = purchase.currency;
  const state = statusFrom("voucher", purchase.ticket_status, () => "processing");
  const failed = state.key === "failed";
  const bonus = purchase.bonus_cents;
  return {
    place: purchase.place?.name ?? i18n.t("pay.code.aPlace"),
    placeId: purchase.place_id,
    placeLinkId: purchase.place_id || null,
    testMode: wallet.test_mode,
    here: balance ? base(wallet, balance).here : null,
    canPay: false,
    canGift: false,
    title: purchase.voucher === "bid" ? "Bid" : "Voucher",
    state,
    kind: failed ? "failed" : "processing",
    steps: failed
      ? { names: [t("tickets.visit.partCard"), state.label], at: 2 }
      : { names: [t("tickets.visit.partCard"), "Paid", ...(bonus > 0 ? [t("tickets.look.bonusReady")] : [])], at: 1 },
    big: moneyLabel(purchase.amount_cents, cur),
    lines: [t(failed ? "tickets.look.failedLine" : "tickets.look.bankConfirming")],
    facts: failed
      ? [{ label: t("tickets.look.yourCredits"), value: moneyLabel(0, cur) }]
      : [
          { label: t("pay.bill.youPay"), value: moneyLabel(purchase.amount_cents, cur) },
          ...(bonus > 0 ? [{ label: t("tickets.look.bonusPct", { pct: share(bonus, purchase.amount_cents) }), value: moneyLabel(bonus, cur) }] : []),
        ],
    events: [
      { what: t("tickets.look.bought"), when: at(purchase.created_at) },
      ...(failed
        ? [{ what: t("tickets.look.payFailed"), state: "bad" as const }]
        : [
            { what: t("tickets.look.bankConfirms"), when: t("tickets.lands.soon"), state: "next" as const },
            ...(bonus > 0 ? [{ what: t("tickets.look.bonusReady"), state: "next" as const }] : []),
          ]),
    ],
    purchaseId: purchase.purchase_id,
    giftId: null,
    legal: failed ? null : { copy: checkoutCopyFrom(wallet.checkout_copy) },
  };
}

/** Every other movement of credit: cashback, a story, credit given or taken
 *  back on a payment, and a gift line whose gift the read no longer holds. */
function line(wallet: WalletRead, balance: WalletBalance, entry: WalletEntry, now: number): Credit {
  const cur = balance.currency;
  const place = balance.place?.name ?? i18n.t("pay.code.aPlace");
  const amount = moneyLabel(Math.abs(entry.amount_cents), cur);
  const gift = entry.gift_id ? wallet.gifts.find((row) => row.gift_id === entry.gift_id) : undefined;
  const out = entry.kind === "gift_out" || entry.kind === "reversal";
  const name =
    entry.kind === "reversal"
      ? i18n.t(entry.payment_id ? "tickets.credit.takenBack" : "tickets.entry.refund")
      : LABEL_KEY[entry.kind]
        ? i18n.t(LABEL_KEY[entry.kind])
        : (WORD[entry.kind] ?? entry.kind);
  const note =
    entry.kind === "gift_in"
      ? i18n.t("tickets.credit.friendSent", { place })
      : entry.kind === "gift_back"
        ? i18n.t("tickets.credit.tookBack", { amount, place })
        : entry.kind === "gift_out"
          ? i18n.t("tickets.credit.youSent", { amount, place })
          : null;
  const held = entry.pending && entry.available_at ? landsWhen(entry.available_at, new Date(now)) : null;
  const shared = base(wallet, balance);
  return {
    ...shared,
    title: "Credits",
    state: creditEntryStatus(entry, { gift: gift ?? null, refunded: false, bonusPending: false }),
    kind: "line",
    steps: null,
    big: `${out ? "−" : entry.kind === "bonus" || entry.kind === "gift_in" ? "+" : ""}${amount}`,
    lines: note ? [note] : [],
    facts: [
      { label: i18n.t("tickets.credit.type"), value: name },
      ...(held ? [{ label: i18n.t("tickets.gift.readyToSpend"), value: held }] : []),
    ],
    events: [{ what: name, when: at(entry.at) }],
    purchaseId: entry.purchase_id ?? null,
    giftId: GIFT_KINDS.has(entry.kind) && gift ? gift.gift_id : null,
    canPay: entry.kind !== "gift_out" && entry.kind !== "gift_back" && shared.canPay,
    legal: null,
  };
}

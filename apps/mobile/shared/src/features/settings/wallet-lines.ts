import { clock, day } from "@/lib/clock";
import i18n from "@/lib/i18n/config";
import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { statusFrom } from "@/lib/ticket-status";
import { entryKeyOf, type WalletRead } from "@/features/wallet";
import { giftStatus, money, voucherStatus } from "./hub";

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
function purchaseLines(purchases: WalletRead["purchases"]): WalletLine[] {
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

/** One row of Tickets › Gifts: the place, who it is with, the signed
 *  amount, and whether a Take back pill sits on it (a waiting gift the
 *  guest sent, the deleted web guest app's GiftTicketRow, MESITA-4324). */
export type GiftLine = WalletLine & { takeBack: boolean };

type GiftRow = WalletRead["gifts"][number];

/** Who the gift is with, from where the guest stands (the deleted web guest app's whoLine):
 *  "From Ana", "Waiting for a friend", "To Ana", or "Sent" with nobody. */
function giftWho(g: Pick<GiftRow, "status" | "sender" | "recipient">): string {
  const sender = g.sender ?? { name: i18n.t("tickets.gift.someone"), you: false };
  if (!sender.you) return i18n.t("tickets.gift.fromName", { name: sender.name || i18n.t("tickets.gift.someone") });
  if (g.status === "open") return i18n.t("pay.send.waitingFriend");
  return g.recipient && g.status === "claimed" ? i18n.t("tickets.gift.toName", { name: g.recipient.name }) : i18n.t("tickets.gift.sent");
}

/** Tickets › Gifts, from the one wallet read (the deleted web guest app's GiftTickets,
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

/** How long until `iso`: "5 min", "1 hr", "3 days", in the phone's language (MESITA-5951, the deleted web guest app's gift-ticket.ts readyIn). */
export function readyIn(iso: string, now: number = Date.now()): string {
  const left = Math.max(Date.parse(iso) - now, 0);
  const hour = 3_600_000;
  if (left < hour) return i18n.t("tickets.minutes", { n: Math.max(Math.ceil(left / 60_000), 1) });
  if (left < 48 * hour) return i18n.t("tickets.hours", { n: Math.round(left / hour) });
  return i18n.t("tickets.days", { n: Math.round(left / (24 * hour)) });
}

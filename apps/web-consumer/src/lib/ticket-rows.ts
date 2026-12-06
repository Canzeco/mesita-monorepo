// THE TICKET ROWS (MESITA-4001, moved out of MeLists unchanged): every
// visit, payment, voucher, gift and refund as the row Me › Tickets draws.
// A PLAIN MODULE ON PURPOSE: no React, so the rows and their signs are
// pinned by src/lib/__tests__/ticket-rows.test.ts. MeLists builds the
// reservation rows and draws them all.

import { entryKindLabel, money, type Wallet, type WalletEntry } from "@/lib/api/wallet";
import type { GuestVisit } from "@/lib/api/tab";
import { href as hrefTo, creditEntryHref } from "@/lib/routes/href";
import { visitMoment } from "@/lib/time-ago";
import { bonusLandsWords } from "@mesita/place-profile/lib/offers";
import { visitTicketStatus, voucherTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import type { TicketKind } from "@/lib/ticket-kinds";
import { catalogStatus, statusFrom, type TicketStatus } from "@/lib/ticket-status";
import type {
  ActivityItem,
  TicketRowKind,
} from "@/components/consumer/activity/ActivityRow";
import { say, sayLocale } from "@/i18n/say";
import { dateTag } from "@/i18n/date-tag";

/** A list of tickets: Reservations, or one kind of ticket. Refunds are a
 *  list of their own in Settings since MESITA-4402, not a ticket kind; their
 *  rows are still read here. */
export type ListType = "reservations" | TicketKind | "refunds";

/** One ticket and where it sorts: Upcoming soonest first, then Past newest
 *  first. */
export type Row = ActivityItem & {
  type: ListType;
  at: string | null;
  upcoming: boolean;
  paymentId?: string | null;
  /** A payment's money in cents, for the Visit it paid (MESITA-4001). */
  payFacts?: PayFacts | null;
};

/** What one payment moved in the guest's credit, in cents (all positive):
 *  credits spent, credit taken back when the bill was refunded (a
 *  `reversal`), credit given back (a `refund`). The legacy `extra` kind is
 *  gone (MESITA-4720). */
export type PayFacts = {
  currency: string;
  credits: number;
  takenBack: number;
  givenBack: number;
};

/** THE KIND WORD (MESITA-4001): what a row is, said first to a screen
 *  reader ("Visit, Taquería Orinoco, …") and drawn as the badge on its
 *  photo (KindBadge). */
export const KIND_WORD: Record<TicketRowKind, string> = {
  visit: "Visit",
  payment: "Payment",
  voucher: "Credit bought",
  bonus: "Bonus",
  gift_in: "Gift received",
  gift_out: "Gift sent",
  gift_back: "Gift taken back",
  gift_link: "Gift link",
  refund: "Refund",
  reversal: "Refund",
  reservation: "Reservation",
  // A paid story reward from before Stories left (MESITA-4766).
  story: "Instagram Story credit",
};

/** A row's title on ONE place's Loyalty Card (MESITA-5215), where the place's
 *  name stands on Me › Tickets: what the row is, in one word or two. */
export const SCOPED_TITLE: Record<TicketRowKind, string> = {
  visit: "Visit",
  payment: "Payment",
  voucher: "Voucher",
  bonus: "Bonus",
  gift_in: "Gift received",
  gift_out: "Gift sent",
  gift_back: "Gift taken back",
  gift_link: "Gift link",
  refund: "Refund",
  reversal: "Refund",
  reservation: "Reservation",
  story: "Instagram Story credit",
};

export const join = (...parts: Array<string | null | false | undefined>) =>
  parts.filter(Boolean).join(" · ");

// ─── Visits ─────────────────────────────────────────────────────────────────

/** A VISIT'S ONE STATUS, FROM THE CATALOG (MESITA-5580): the server's
 *  `ticket_status`. A read without it is read by the catalog's mapper from
 *  the handshake step (`state`); never from the older tab word in `status`,
 *  which no guest screen reads (MESITA-5804). In progress · Completed ·
 *  Cancelled. */
export function visitStatus(v: { ticket_status?: string | null; state?: string | null }): TicketStatus<"visit"> {
  return statusFrom("visit", v.ticket_status, () => visitTicketStatus({ status: v.state ?? "" }) ?? "in_progress");
}

/** What an In progress visit's handshake step adds under its status, one
 *  quiet sentence (MESITA-5804: from `state`, never the tab word). An
 *  accepted bill (the guest is paying) says nothing, and so does a read
 *  without the step: a visit read in progress is an accepted bill. */
export function visitStepNote(state: string | null | undefined, lng?: string): string | null {
  if (state === "open") return say("tickets.step.open", undefined, lng);
  if (state === "sent" || state === "declined") return say("tickets.step.sent", undefined, lng);
  return null;
}

/** A VOUCHER'S ONE STATUS, FROM THE CATALOG (MESITA-5580): the server's
 *  `ticket_status` on the purchase's line; an answer from before MESITA-5545
 *  is read by the catalog's mapper from what the wallet lines say: refunded
 *  (a reversal on the purchase), the card still going through (`paying`),
 *  and when its bonus lands. Processing · Paid, bonus pending · Completed ·
 *  Failed · Disputed · Refunded. */
export function voucherStatus(
  v: {
    ticket_status?: string | null;
    refunded: boolean;
    paying: boolean;
    bonus?: Pick<WalletEntry, "pending" | "available_at"> | null;
  },
  nowMs: number = Date.now(),
): TicketStatus<"voucher"> {
  return statusFrom("voucher", v.ticket_status, () => {
    // The line's own `pending` says the bonus is still on hold, whatever
    // this phone's clock reads: the mapper is given a time still ahead.
    const bonusAt = v.bonus?.pending
      ? new Date(Math.max(Date.parse(v.bonus.available_at ?? "") || 0, nowMs + 60_000)).toISOString()
      : null;
    const stored = v.refunded ? "refunded" : v.paying ? "open" : "paid";
    return voucherTicketStatus({ status: stored, bonus_available_at: bonusAt }, nowMs) ?? "completed";
  });
}

/** A bill still open: the live pay screen, Tickets' "Open now" card, and
 *  the red dot on Me's Tickets box (MESITA-3885). */
export function isOpenVisit(v: Pick<GuestVisit, "ticket_status" | "state">): boolean {
  return visitStatus(v).key === "in_progress";
}

/** A visit is a ticket once money moved (MESITA-3997, Pato: "after payment
 *  process, else don't create the ticket"): paid, and signed when the guest
 *  paid it themselves. A waiter's bill still open stays too: nothing else
 *  reaches it. A cancelled or expired bill, and the guest's own bill waiting
 *  for the signature (Pay and the amber row hold it), are not tickets. */
export function isTicketVisit(v: Pick<GuestVisit, "ticket_status" | "state" | "origin" | "verified_at">): boolean {
  if (visitStatus(v).key === "completed") return v.origin !== "guest" || !!v.verified_at;
  return isOpenVisit(v) && v.origin !== "guest";
}

/** The money a visit's payments moved, summed over its parts. */
function visitFacts(
  ids: string[],
  facts: Map<string, PayFacts>,
): PayFacts | null {
  const list = ids.map((id) => facts.get(id)).filter((f): f is PayFacts => !!f);
  if (list.length === 0) return null;
  return {
    currency: list[0].currency,
    credits: list.reduce((n, f) => n + f.credits, 0),
    takenBack: list.reduce((n, f) => n + f.takenBack, 0),
    givenBack: list.reduce((n, f) => n + f.givenBack, 0),
  };
}

/** The refunds folded into a payment, as words on its line (MESITA-4001):
 *  "Credit taken back · −$X", "Credit given back · +$X". */
function foldedNotes(f: PayFacts | null): Array<string | null> {
  if (!f) return [];
  return [
    f.takenBack > 0 ? say("tickets.row.takenBack", { amount: `−${money(f.takenBack, f.currency)}` }) : null,
    f.givenBack > 0 ? say("tickets.row.givenBack", { amount: `+${money(f.givenBack, f.currency)}` }) : null,
  ];
}

/** A visit's row: what it came to, when, and what it gave (MESITA-4893); the
 *  waiter is on its ticket. `facts`: each payment's money
 *  by its id, from the wallet (a payment lives on its Visit, MESITA-3697). */
export function visitRows(
  visits: GuestVisit[],
  facts: Map<string, PayFacts>,
): Row[] {
  return visits.filter(isTicketVisit).map((v) => {
    const status = visitStatus(v);
    const open = status.key === "in_progress";
    const at = v.paid_at ?? v.created_at;
    const back = v.cashback_cents ?? 0;
    // What the visit came to, as its receipt says it.
    const total =
      v.bill_cents != null
        ? money(v.bill_cents + v.tip_cents, v.currency)
        : null;
    // An open bill is the live pay screen; a finished one is its one-page
    // summary (MESITA-3770: "the live workflow and the output must be
    // different").
    const href = open ? hrefTo("payBill", { billId: v.tab_id }) : hrefTo("visit", { visitId: v.tab_id });
    const f = visitFacts(v.part_payment_ids, facts);
    return {
      key: `v-${v.tab_id}`,
      type: "visits",
      kind: "visit",
      sign: null,
      at,
      upcoming: open,
      // PENDING IS YELLOW (Pato, 2026-11-21, MESITA-4623).
      pending: open,
      place: v.place.name ?? say("pay.code.aPlace"),
      photo: v.place.photo_url,
      // ONE STATUS ON EVERY TICKET (Pato, MESITA-5279), FROM THE CATALOG
      // (MESITA-5580): In progress while the bill is open, Completed once
      // paid. A visit has no Refunded status: credit the place took back or
      // gave back is words on its line (foldedNotes).
      status,
      plain: true,
      big: total ?? say("tickets.row.waitingBill"),
      money: total != null,
      line: join(
        open && say("tickets.row.started"),
        at && visitMoment(at),
        status.key === "completed" && back > 0 && say("tickets.row.cashback", { amount: `+${money(back, v.currency)}` }),
        ...foldedNotes(f),
      ),
      href,
      action: open
        ? { label: total ? "Continue paying" : "Open", href }
        : undefined,
    };
  });
}

// ─── The wallet: payments, vouchers, gifts ───────────────────────────────

// GIFTS ARE THEIR OWN LIST (MESITA-4036): a gift entry is never a row here;
// Tickets' Gifts list draws the server's gifts, sender to receiver.
const GIFT_KINDS = new Set(["gift_out", "gift_in", "gift_back"]);
const BOUGHT_KINDS = new Set(["prepay", "voucher"]);
/** What a purchase's refund sent back to the card: the server's figure, else
 *  (a wallet cached from an older server) the credit taken. */
export const backToCard = (reversals: WalletEntry[]) =>
  reversals.find((x) => x.refunded_cents !== undefined)?.refunded_cents ?? Math.abs(sum(reversals));
const sum = (es: WalletEntry[]) => es.reduce((n, e) => n + e.amount_cents, 0);

/** A time zone the runtime knows, else undefined (the device's own). */
function validZone(tz: string | null | undefined): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** When a held bonus turns spendable, in the guest's own clock unless a
 *  `timeZone` is given: "at 6:40 PM" today, "on Dec 2" later, "soon" when the
 *  read has no time (MESITA-5229). In `lng` when given, else the shared
 *  instance's language: "a las 18:40", "el 2 dic", "pronto" (MESITA-5954).
 *  Tickets rows and the bill receipt both read it, one rule (MESITA-6112). */
export function landsWhen(at: string | null | undefined, now: Date = new Date(), lng?: string, timeZone?: string | null): string {
  if (!at) return say("tickets.lands.soon", undefined, lng);
  const d = new Date(at);
  if (Number.isNaN(d.getTime()) || d.getTime() <= now.getTime()) return say("tickets.lands.soon", undefined, lng);
  const tag = dateTag(sayLocale(lng));
  const tz = validZone(timeZone);
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: tz });
  if (day(d) === day(now))
    return say("tickets.lands.at", { time: d.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit", timeZone: tz }) }, lng);
  return say("tickets.lands.on", { date: d.toLocaleDateString(tag, { month: "short", day: "numeric", timeZone: tz }) }, lng);
}

/** A voucher's bonus on its line: "+MX$200 bonus", or while you still
 *  wait for it "+MX$200 bonus on Dec 2" (MESITA-5229). */
function bonusWords(bonus: WalletEntry, cur: string, refunded: boolean): string {
  const amount = say("tickets.row.bonusAmount", { amount: `+${money(bonus.amount_cents, cur)}` });
  return bonus.pending && !refunded ? `${amount} ${landsWhen(bonus.available_at)}` : amount;
}

export function walletRows(w: Wallet): Row[] {
  const out: Row[] = [];
  for (const b of w.balances) {
    const place = b.place?.name ?? say("pay.code.aPlace");
    const photo = b.place?.photo ?? null;
    const cur = b.currency;
    const href = hrefTo("walletPlace", { placeId: b.place_id });
    const byPayment = new Map<string, WalletEntry[]>();
    const bonuses = b.entries.filter((e) => e.kind === "bonus");
    const usedBonus = new Set<WalletEntry>();
    const refundSeen = new Set<string>();

    b.entries.forEach((e, i) => {
      if (
        e.payment_id &&
        (e.kind === "spend" ||
          e.kind === "reversal" ||
          // Credit given back on a payment folds into it (MESITA-4001); the
          // CHECK gives every `refund` entry a payment id.
          e.kind === "refund")
      ) {
        const g = byPayment.get(e.payment_id) ?? [];
        g.push(e);
        byPayment.set(e.payment_id, g);
        return;
      }
      if (e.kind === "spend") {
        // An entry from before payments had ids: no receipt to open.
        out.push(
          paymentRow(
            `p-${b.place_id}-${e.at}-${i}`,
            place,
            photo,
            cur,
            [e],
            null,
            href,
          ),
        );
        return;
      }
      if (BOUGHT_KINDS.has(e.kind)) {
        // Its bonus: by purchase when both carry one, else by the same
        // instant (MESITA-4627).
        const bonus = bonuses.find(
          (x) => !usedBonus.has(x) && (e.purchase_id && x.purchase_id ? x.purchase_id === e.purchase_id : x.at === e.at),
        );
        if (bonus) usedBonus.add(bonus);
        // A refunded purchase reads Refunded, as its page does (CreditEntry
        // stateOf), never as money on its way.
        const refunded =
          !!e.purchase_id &&
          b.entries.some((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === e.purchase_id);
        const pending = !refunded && (e.pending || !!bonus?.pending);
        out.push({
          key: `b-${b.place_id}-${e.at}-${i}`,
          type: "vouchers",
          kind: "voucher",
          sign: refunded ? null : "+",
          at: e.at,
          upcoming: false,
          place,
          photo,
          // THE STATUS BOX (MESITA-5279), FROM THE CATALOG (MESITA-5580):
          // Processing while the card goes through, Paid, bonus pending
          // while only its bonus is on hold (MESITA-5229; the line says when
          // it lands), Completed once all of it is spendable, Refunded.
          status: voucherStatus({ ticket_status: e.ticket_status, refunded, paying: e.pending, bonus }),
          // STILL LANDING IS BLUE (Pato, 2026-11-21, MESITA-4625).
          landing: pending,
          big: money(e.amount_cents, cur),
          money: true,
          line: join(entryKindLabel(e.kind), bonus && bonusWords(bonus, cur, refunded)),
          // On the place's own card the title already says Voucher.
          sub: join(bonus && bonusWords(bonus, cur, refunded)),
          href: creditEntryHref(b.place_id, e),
        });
        return;
      }
      if (e.kind === "reversal") {
        // A purchase refunded (no payment id): one Refund ticket per purchase
        // (MESITA-3855, MESITA-4010). Its money goes back to the card, so no
        // sign.
        const pid = e.purchase_id;
        if (pid) {
          if (refundSeen.has(pid)) return;
          refundSeen.add(pid);
        }
        const all = pid
          ? b.entries.filter((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === pid)
          : [e];
        out.push({
          key: `rv-${b.place_id}-${e.at}-${i}`,
          type: "refunds",
          kind: "refund",
          at: e.at,
          upcoming: false,
          place,
          photo,
          status: catalogStatus("voucher", "refunded"),
          big: money(backToCard(all), cur),
          money: true,
          line: say("tickets.row.backToCard"),
          href: creditEntryHref(b.place_id, e),
        });
        return;
      }
      if (GIFT_KINDS.has(e.kind)) return;
    });

    // A bonus with no purchase beside it is its own prepayment ticket.
    for (const [i, e] of bonuses.entries()) {
      if (usedBonus.has(e)) continue;
      out.push({
        key: `bo-${b.place_id}-${e.at}-${i}`,
        type: "vouchers",
        kind: "bonus",
        sign: "+",
        at: e.at,
        upcoming: false,
        place,
        photo,
        status: voucherStatus({ ticket_status: e.ticket_status, refunded: false, paying: false, bonus: e }),
        landing: e.pending,
        big: money(e.amount_cents, cur),
        money: true,
        line: e.pending ? say("tickets.row.bonusWhen", { when: landsWhen(e.available_at) }) : say("tickets.entry.bonus"),
        sub: e.pending ? say("tickets.row.landsWhen", { when: landsWhen(e.available_at) }) : "",
        href: creditEntryHref(b.place_id, e),
      });
    }

    for (const [id, g] of byPayment)
      out.push(
        paymentRow(`p-${id}`, place, photo, cur, g, id, hrefTo("payReceipt", { paymentId: id })),
      );
  }

  return out;
}

/** One payment that paid no Visit (MESITA-4001): credits spent read
 *  "−$X" (credit went out); with no spend line it is not claimed as cash: it
 *  reads "Payment", in words, with no sign. Refunds folded into it are words
 *  on its line. */
export function paymentRow(
  key: string,
  place: string,
  photo: string | null,
  cur: string,
  g: WalletEntry[],
  paymentId: string | null,
  href: string,
): Row {
  const total = (kind: string) =>
    Math.abs(sum(g.filter((e) => e.kind === kind)));
  const facts: PayFacts = {
    currency: cur,
    credits: total("spend"),
    takenBack: total("reversal"),
    givenBack: total("refund"),
  };
  const at = g.map((e) => e.at).sort()[0]!;
  const spent = facts.credits > 0;
  return {
    key,
    type: "visits",
    kind: "payment",
    sign: spent ? "−" : null,
    paymentId,
    payFacts: facts,
    at,
    upcoming: false,
    place,
    photo,
    // A payment is a paid bill: Completed. What was refunded on it is words
    // on its line (foldedNotes), never a status of its own (MESITA-5580).
    status: catalogStatus("visit", "completed"),
    big: spent ? money(facts.credits, cur) : say("pay.strip.payment"),
    money: spent,
    line: join(
      spent ? "Credits" : null,
      ...foldedNotes(facts),
      g.some((e) => e.pending) && say("tickets.row.pending"),
    ),
    href,
  };
}

// ── The bill receipt's credit lines (MESITA-5145) ────────────────────────────

/** Whenever credit paid part of a bill: "Paid with your credits: MX$500",
 *  from the tab's credits-applied amount whatever the credit's source, then
 *  "Left at <place>: MX$500", with the next bonus when one waits ("+MX$150
 *  lands at 18:40" in `timeZone`, else the device's like Tickets, "landed" once passed, "· more
 *  pending" with several; "+$X pending" when its time is unknown). Null when
 *  no credit paid the bill. */
export function billCreditLines(args: {
  creditCents: number;
  currency: string;
  placeName: string;
  /** The guest's spendable balance at the place after the bill; null unknown. */
  leftCents: number | null;
  /** Bonus still pending at the place. */
  pendingCents?: number;
  /** When the next pending bonus lands, if the read carries it. */
  nextBonusAt?: string | null;
  timeZone?: string | null;
  morePending?: boolean;
  now?: Date;
}): { paid: string; left: string | null } | null {
  if (args.creditCents <= 0) return null;
  const paid = say("tickets.credit.paid", { amount: money(args.creditCents, args.currency) });
  if (args.leftCents === null) return { paid, left: null };
  let left = say("tickets.credit.left", { place: args.placeName, amount: money(args.leftCents, args.currency) });
  const pending = args.pendingCents ?? 0;
  if (pending > 0) {
    left += args.nextBonusAt
      ? ` · ${bonusLandsWords(pending, args.currency, args.nextBonusAt, { timeZone: args.timeZone, now: args.now, more: args.morePending, locale: sayLocale() })}`
      : ` · ${say("pay.row.pending", { amount: `+${money(pending, args.currency)}` })}`;
  }
  return { paid, left };
}

// HOW THIS BILL IS PAID (MESITA-6785): one pure answer for the Payment step.
// The screen draws and sends only what `payChoice` returns: the options, the
// one chosen, the button, the card and the message with its place. No React,
// no network.
//
// It never moves to another card by itself. The table is chosen by itself
// only while no card was chosen on this bill: the place takes none, the guest
// has none, or the cards did not load.

import i18n from "@/lib/i18n/config";
import { moneyLabel } from "@/generated/shared/lib/money";

import { billCardCharge, billCardGone, billCardMinCents, billCardRefusalKey } from "./bill-card";
import type { MethodCard } from "./method";
import type { GuestBill } from "./visit";

export type CardsRead =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "read"; cards: MethodCard[]; defaultId: string | null };

export type PayPick = { kind: "card"; id: string } | { kind: "table" };

/** What this phone remembers about paying one bill. */
export type PayMemory = {
  billId: string;
  /** The option that is on, by a tap or by itself; null: nothing chosen. */
  pick: PayPick | null;
  /** A card was on at some point: the table is never chosen by itself again. */
  cardWasOn: boolean;
  refused: { cardId: string; code: string | null; line: string | null } | null;
  /** The server said this bill takes no card: card_off, no_account, card_minimum. */
  cardOff: string | null;
  /** A card Pay with no answer, since when: nothing can be paid until a read
   *  that started after it says where the bill stands. */
  lostAt: number | null;
};

export type PayEvent =
  | { type: "bill"; billId: string }
  | { type: "on"; pick: PayPick }
  | { type: "tap"; pick: PayPick }
  | { type: "refused"; cardId: string; code: string | null; line: string | null }
  | { type: "lost"; at: number }
  | { type: "read"; billId: string | null; startedAt: number };

export const emptyPay = (billId: string): PayMemory => ({ billId, pick: null, cardWasOn: false, refused: null, cardOff: null, lostAt: null });

/** Refusals that close the card for this bill. */
function closesCard(code: string | null): boolean {
  return billCardGone(code) || code === "card_minimum";
}

/** Refusals of one card: it says why, and nothing is chosen until a tap. */
function refusesCard(code: string | null): boolean {
  return code === "card_declined" || code === "card_needs_auth" || code === "card_not_found";
}

export function payMemory(was: PayMemory, event: PayEvent): PayMemory {
  switch (event.type) {
    case "bill":
      return was.billId === event.billId ? was : emptyPay(event.billId);
    case "on":
      return { ...was, pick: event.pick, cardWasOn: was.cardWasOn || event.pick.kind === "card" };
    case "tap":
      // A tap is a new try: the last refusal's line goes.
      return { ...was, pick: event.pick, cardWasOn: was.cardWasOn || event.pick.kind === "card", refused: null };
    case "refused": {
      const refused = { cardId: event.cardId, code: event.code, line: event.line };
      if (closesCard(event.code)) return { ...was, pick: null, cardWasOn: true, refused, cardOff: event.code };
      return { ...was, pick: refusesCard(event.code) ? null : was.pick, cardWasOn: true, refused };
    }
    case "lost":
      return { ...was, lostAt: event.at };
    case "read":
      return was.lostAt !== null && event.billId === was.billId && event.startedAt > was.lostAt ? { ...was, lostAt: null } : was;
  }
}

/** A lost card answer still unknown after this long: the guest asks the waiter. */
export const LOST_ASK_MS = 30_000;

export type CardOption =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "add" }
  | { state: "ready"; card: MethodCard };

export type PayChoice = {
  /** "credits": nothing is left to pay, so there is no question. */
  ask: "credits" | "table" | "both";
  /** The question is only about the tip: credits pay the whole bill. */
  tipOnly: boolean;
  card: CardOption | null;
  chosen: PayPick | null;
  cents: number;
  /** What the button sends; null while it is closed. */
  send: { tender: "card"; cardId: string } | { tender: "table" } | { tender: "credits" } | null;
  button: string;
  /** Both options are closed: a payment is not known yet. */
  locked: boolean;
  message: { at: "card" | "table" | "notice"; text: string } | null;
};

export function payChoice(input: {
  bill: GuestBill;
  cards: CardsRead;
  memory: PayMemory;
  prepayProcessing: boolean;
  stale: boolean;
  now: number;
}): PayChoice | null {
  const { bill, cards, memory } = input;
  const quote = bill.quote;
  if (!quote) return null;
  const cents = quote.outsideCents;
  const amount = moneyLabel(cents, bill.currency);
  const locked = memory.lostAt !== null;
  const closed = locked || input.stale || input.prepayProcessing;
  const lost = locked ? { at: "notice" as const, text: i18n.t(input.now - (memory.lostAt ?? 0) >= LOST_ASK_MS ? "pay.choice.lostAsk" : "pay.choice.lost") } : null;

  if (cents <= 0) {
    return {
      ask: "credits", tipOnly: false, card: null, chosen: null, cents: 0, locked,
      send: closed ? null : { tender: "credits" },
      button: i18n.t(input.prepayProcessing ? "pay.offer.processing" : "pay.choice.credits"),
      message: lost,
    };
  }

  // Why no card can pay this bill, when the place takes cards at all.
  const tooSmall = bill.cardPay && cents < billCardMinCents(bill.currency);
  const cardOpen = billCardCharge(bill) !== null && memory.cardOff === null && !bill.waiterReady;
  const card: CardOption | null = !cardOpen
    ? null
    : cards.state !== "read" ? { state: cards.state }
      : (() => {
          const id = memory.pick?.kind === "card" ? memory.pick.id : (memory.refused?.cardId ?? cards.defaultId);
          const shown = cards.cards.find((c) => c.id === id) ?? cards.cards.find((c) => c.id === cards.defaultId) ?? cards.cards[0];
          return shown ? { state: "ready" as const, card: shown } : { state: "add" as const };
        })();

  const chosen = ((): PayPick | null => {
    const pick = memory.pick;
    if (pick?.kind === "table") return pick;
    if (pick?.kind === "card") return card?.state === "ready" && card.card.id === pick.id ? pick : null;
    if (memory.cardWasOn) return null;
    if (!card || card.state === "failed" || card.state === "add") return { kind: "table" };
    return card.state === "ready" ? { kind: "card", id: card.card.id } : null;
  })();

  const refused = memory.refused;
  const key = refused ? (refused.code === "card_not_found" ? "pay.choice.cardGone" : billCardRefusalKey(refused.code)) : null;
  const refusedText = refused ? (key ? i18n.t(key) : (refused.line ?? i18n.t("pay.billCard.failed"))) : null;
  const message: PayChoice["message"] = lost
    ?? (bill.waiterReady ? { at: "table", text: i18n.t("pay.choice.waiterTook") }
      : refusedText ? { at: card?.state === "ready" ? "card" : "table", text: memory.cardOff && billCardGone(memory.cardOff) ? i18n.t("pay.choice.placeStopped") : refusedText }
      : tooSmall ? { at: "table", text: i18n.t("pay.billCard.minimum") }
      : null);

  const open = !closed && chosen !== null;
  return {
    ask: card ? "both" : "table",
    tipOnly: bill.tipCents > 0 && quote.creditCents >= (bill.billCents ?? 0) && (bill.billCents ?? 0) > 0,
    card,
    chosen,
    cents,
    locked,
    send: !open ? null : chosen.kind === "card" ? { tender: "card", cardId: chosen.id } : { tender: "table" },
    button: input.prepayProcessing
      ? i18n.t("pay.offer.processing")
      : !chosen ? i18n.t("pay.choice.choose")
      : i18n.t(chosen.kind === "card" ? "pay.choice.card" : "pay.choice.table", { amount }),
    message,
  };
}

/** The option `payChoice` put on by itself, to be remembered: it then stays
 *  until the guest taps, whatever the cards do next. */
export function pickToKeep(choice: PayChoice | null, memory: PayMemory): PayPick | null {
  return choice?.chosen && memory.pick === null ? choice.chosen : null;
}

/** The card a Prepay on this bill charges: the one picked here, else the
 *  default. */
export function cardFor(read: CardsRead, memory: PayMemory): MethodCard | null {
  if (read.state !== "read") return null;
  const id = memory.pick?.kind === "card" ? memory.pick.id : read.defaultId;
  return read.cards.find((c) => c.id === id) ?? read.cards.find((c) => c.id === read.defaultId) ?? null;
}

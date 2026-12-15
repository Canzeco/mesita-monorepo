import { LOST_ASK_MS, cardFor, emptyPay, payChoice, payMemory, pickToKeep, type CardsRead, type PayEvent, type PayMemory } from "./pay-choice";
import { quoteWith, type GuestBill } from "./visit";

// MESITA-6785 (money): the options, the one chosen, the button and the charge
// always agree, and nothing is paid twice.

const VISA = { id: "pm_visa", brand: "visa", last4: "4242" };
const AMEX = { id: "pm_amex", brand: "amex", last4: "0005" };
const CARDS: CardsRead = { state: "read", cards: [VISA, AMEX], defaultId: VISA.id };

const bill = (o: Partial<GuestBill> = {}, quote: { outsideCents: number; creditCents: number } = { outsideCents: 26_300, creditCents: 45_000 }): GuestBill => ({
  id: "b1", state: "sent", version: 1, currency: "mxn", billCents: 62_000, tipCents: 9_300, expiresAt: "", attemptId: null, notReceived: false, paidAt: null,
  checking: false, otherQuietS: null, leftBy: null, deadlineAt: "", endedBy: null, notMine: false, cancelReason: null, topic: null,
  cardPay: true, testMode: false, tender: null, place: { id: "p1", name: "Casa Lola", photo: null }, quote: { ...quote, cashbackBps: 0, cashbackCents: 0 }, ...o,
});

type Over = { bill?: GuestBill; cards?: CardsRead; memory?: PayMemory; prepayProcessing?: boolean; stale?: boolean; now?: number };
const see = (o: Over = {}) => payChoice({ bill: bill(), cards: CARDS, memory: emptyPay("b1"), prepayProcessing: false, stale: false, now: 0, ...o })!;
const after = (...events: PayEvent[]) => events.reduce(payMemory, emptyPay("b1"));
/** What the screen does on its own: an option that came on is remembered. */
const settle = (memory: PayMemory, o: Over = {}) => {
  const pick = pickToKeep(see({ ...o, memory }), memory);
  return pick ? payMemory(memory, { type: "on", pick }) : memory;
};
const tapVisa: PayEvent = { type: "tap", pick: { kind: "card", id: VISA.id } };
const tapTable: PayEvent = { type: "tap", pick: { kind: "table" } };
const refuse = (code: string | null): PayEvent => ({ type: "refused", cardId: VISA.id, code, line: null });

test("a saved card: the default one is on, and the button charges it", () => {
  expect(see()).toMatchObject({ ask: "both", button: "Pay MX$263 with card", send: { tender: "card", cardId: VISA.id } });
});

test("the table, by a tap, sends no card", () => {
  expect(see({ memory: after(tapTable) })).toMatchObject({ button: "Continue", send: { tender: "table" } });
});

test("no cards here, or an amount under Stripe's minimum: only the table", () => {
  expect(see({ bill: bill({ cardPay: false }) })).toMatchObject({ ask: "table", card: null, send: { tender: "table" }, message: null });
  const small = see({ bill: bill({}, { outsideCents: 900, creditCents: 0 }) });
  expect(small).toMatchObject({ ask: "table", send: { tender: "table" } });
  expect(small.message?.at).toBe("table");
});

test("no saved card: the table is on, with Add a card", () => {
  expect(see({ cards: { state: "read", cards: [], defaultId: null } })).toMatchObject({ card: { state: "add" }, send: { tender: "table" } });
});

test("cards loading close the button until the table is tapped; failed to load opens the table", () => {
  expect(see({ cards: { state: "loading" } })).toMatchObject({ send: null, button: "Choose how to pay" });
  expect(see({ cards: { state: "loading" }, memory: after(tapTable) }).send).toEqual({ tender: "table" });
  const kept = settle(emptyPay("b1"), { cards: { state: "failed" } });
  expect(kept.pick).toEqual({ kind: "table" });
  // The list loads late: the guest's screen does not jump to the card.
  expect(see({ memory: kept }).send).toEqual({ tender: "table" });
});

test.each(["card_declined", "card_needs_auth"])("%s: nothing is on, the card says why and can be tapped again", (code) => {
  const refused = payMemory(settle(emptyPay("b1")), refuse(code));
  expect(see({ memory: refused })).toMatchObject({ chosen: null, send: null, button: "Choose how to pay", message: { at: "card" } });
  expect(see({ memory: payMemory(refused, tapVisa) })).toMatchObject({ send: { tender: "card", cardId: VISA.id }, message: null });
});

test.each(["card_off", "no_account", "card_minimum"])("%s: only the table is left, and the guest taps it", (code) => {
  const refused = payMemory(settle(emptyPay("b1")), refuse(code));
  expect(see({ memory: refused })).toMatchObject({ ask: "table", card: null, chosen: null, send: null, message: { at: "table" } });
  expect(see({ memory: payMemory(refused, tapTable) }).send).toEqual({ tender: "table" });
});

test("card_failed keeps the card on, with its line", () => {
  expect(see({ memory: payMemory(settle(emptyPay("b1")), refuse("card_failed")) })).toMatchObject({ send: { tender: "card", cardId: VISA.id }, message: { at: "card" } });
});

test("the card on is removed: nothing is on, and no other card takes its place", () => {
  const memory = settle(emptyPay("b1"));
  expect(see({ memory, cards: { state: "read", cards: [AMEX], defaultId: AMEX.id } })).toMatchObject({ chosen: null, send: null });
  expect(see({ memory, bill: bill({ cardPay: false }) })).toMatchObject({ chosen: null, send: null });
});

test("a new default, or a Prepay that changes the total, never changes the card on", () => {
  const memory = settle(emptyPay("b1"));
  const later = see({ memory, cards: { ...CARDS, defaultId: AMEX.id } as CardsRead, bill: bill({ version: 2 }, { outsideCents: 9_300, creditCents: 62_000 }) });
  expect(later).toMatchObject({ cents: 9_300, button: "Pay MX$93 with card", send: { tender: "card", cardId: VISA.id } });
  expect(cardFor({ ...CARDS, defaultId: AMEX.id } as CardsRead, memory)).toEqual(VISA);
});

test("credits that pay it all ask nothing", () => {
  expect(see({ bill: bill({}, { outsideCents: 0, creditCents: 71_300 }) })).toMatchObject({ ask: "credits", button: "Pay with my credits", send: { tender: "credits" } });
});

test("a Prepay going through or a stale total closes the button", () => {
  expect(see({ prepayProcessing: true }).send).toBeNull();
  expect(see({ stale: true }).send).toBeNull();
  expect(see({ stale: true, bill: bill({}, { outsideCents: 0, creditCents: 71_300 }) }).send).toBeNull();
});

test("Use my credits off: the whole bill and tip are asked, and paid in full", () => {
  const off = quoteWith(bill({}, { outsideCents: 0, creditCents: 71_300 }), false);
  expect(see({ bill: off })).toMatchObject({ ask: "both", cents: 71_300, button: "Pay MX$713 with card", send: { tender: "card", cardId: VISA.id } });
  expect(quoteWith(bill(), true)).toEqual(bill());
});

test("a lost card answer closes everything until a read that started after it", () => {
  const lost = after(tapVisa, { type: "lost", at: 1_000 });
  expect(see({ memory: lost, now: 1_000 })).toMatchObject({ locked: true, send: null, message: { at: "notice", text: "Don't pay again yet." } });
  expect(see({ memory: lost, now: 1_000 + LOST_ASK_MS }).message?.text).toContain("Check with your waiter");
  // A read from before the loss, or of another bill, proves nothing.
  expect(payMemory(lost, { type: "read", billId: "b1", startedAt: 999 }).lostAt).toBe(1_000);
  expect(payMemory(lost, { type: "read", billId: "b2", startedAt: 2_000 }).lostAt).toBe(1_000);
  expect(see({ memory: payMemory(lost, { type: "read", billId: "b1", startedAt: 1_001 }) }).send).toEqual({ tender: "card", cardId: VISA.id });
});

test("another bill forgets the last one's card and refusal", () => {
  expect(payMemory(after(tapVisa, refuse("card_off")), { type: "bill", billId: "b2" })).toEqual(emptyPay("b2"));
});

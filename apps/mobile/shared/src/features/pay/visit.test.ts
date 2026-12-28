import { atTheTable, codePhase, connectionLine, hidePayable, type GuestBill } from "./visit";

function bill(patch: Partial<GuestBill>): GuestBill {
  return {
    id: "b",
    state: "sent",
    version: 1,
    currency: "usd",
    billCents: 1000,
    tipCents: 0,
    attemptId: null,
    leftBy: null,
    deadlineAt: "2099-01-01T00:00:00Z",
    endedBy: null,
    notMine: false,
    cancelReason: null,
    topic: null,
    testMode: false,
    tender: null,
    notReceived: false,
    paidAt: null,
    checking: false,
    otherQuietS: null,
    place: { id: "p", name: "Place", photo: null },
    quote: {
      outsideCents: 1000,
      creditCents: 0,
    },
    ...patch,
  };
}

test("an open bill with typing is the live bill, not a total to pay", () => {
  expect(codePhase({ bill: bill({ state: "open", quote: null }), typing: { billCents: 500, tipCents: 0, step: "bill", deadlineAt: null }, hideWriting: false })).toBe("writing");
});

test("a sent bill with no quote is not payable", () => {
  expect(codePhase({ bill: bill({ quote: null }), typing: null, hideWriting: false })).toBe("over");
});

test("a sent bill is the payment, and accepted waits for the waiter", () => {
  const base = { typing: null, hideWriting: false };
  expect(codePhase({ ...base, bill: bill({ state: "sent" }) })).toBe("sent");
  expect(codePhase({ ...base, bill: bill({ state: "accepted" }) })).toBe("accepted");
  expect(codePhase({ ...base, bill: bill({ state: "paid" }) })).toBe("paid");
});

test("a failed re-read hides the payable total", () => {
  expect(hidePayable(1)).toBe(false);
  expect(hidePayable(2)).toBe(true);
});

test("a lost connection after a payment was given or sent says not to pay again", () => {
  expect(connectionLine(bill({ state: "confirming" }))).toBe("Checking… Don't pay again. Ask your waiter if it went through.");
  expect(connectionLine(bill({ state: "accepted" }))).toBe("Checking… Don't pay again. Ask your waiter if it went through.");
  expect(connectionLine(bill({ state: "sent" }))).toBe("No connection. If it stays, pay normally: nothing was used.");
  expect(connectionLine(bill({ state: "sent" }), true)).toBe("Checking… Don't pay again. Ask your waiter if it went through.");
  expect(connectionLine(bill({ state: "sent" }), false, true)).toBe("No connection. If you already paid your waiter, don't pay again.");
});

test("the amount given to the waiter stands when credits land, and ends with another total or fewer credits", () => {
  const quote = (creditCents: number) => ({ creditCents, outsideCents: 1000 - creditCents });
  const went = { billId: "b", total: 1000, credits: 200 };
  expect(atTheTable(bill({ version: 2, quote: quote(1000) }), went)?.quote).toEqual(quote(200));
  expect(atTheTable(bill({ version: 3, notReceived: true, quote: quote(400) }), went)?.quote).toEqual(quote(200));
  expect(atTheTable(bill({ version: 2, billCents: 2000, quote: quote(1000) }), went)).toBeNull();
  expect(atTheTable(bill({ version: 2, quote: quote(100) }), went)).toBeNull();
  expect(atTheTable(bill({ id: "other", quote: quote(1000) }), went)).toBeNull();
  expect(atTheTable(bill({ state: "accepted", quote: quote(200) }), went)).toBeNull();
});

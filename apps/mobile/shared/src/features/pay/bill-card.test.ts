// MESITA-6656: what the guest's card is charged on a bill (money).
import { billCardCharge, billCardNext } from "./bill-card";

const quote = (outsideCents: number) => ({ outsideCents, creditCents: 0, cashbackBps: 0, cashbackCents: 0 });

describe("billCardCharge", () => {
  test("the card pays what credit leaves: the bill's rest and the tip", () => {
    expect(billCardCharge({ cardPay: true, currency: "mxn", quote: quote(660_00) })).toBe(660_00);
  });
  test("no card where the place does not take it, nothing is left, or under Stripe's MX$10", () => {
    expect(billCardCharge({ cardPay: false, currency: "mxn", quote: quote(660_00) })).toBeNull();
    expect(billCardCharge({ cardPay: true, currency: "mxn", quote: null })).toBeNull();
    expect(billCardCharge({ cardPay: true, currency: "mxn", quote: quote(0) })).toBeNull();
    expect(billCardCharge({ cardPay: true, currency: "mxn", quote: quote(999) })).toBeNull();
    expect(billCardCharge({ cardPay: true, currency: "mxn", quote: quote(1000) })).toBe(1000);
    expect(billCardCharge({ cardPay: true, currency: "usd", quote: quote(50) })).toBe(50);
  });
});

describe("billCardNext", () => {
  test("3-D Secure runs the bank's check; anything else waits on the bill poll", () => {
    expect(billCardNext({ card: { status: "requires_action", client_secret: "pi_1_secret" } })).toBe("bank_check");
    expect(billCardNext({ card: { status: "requires_action", client_secret: null } })).toBe("poll");
    expect(billCardNext({ card: { status: "succeeded" } })).toBe("poll");
    expect(billCardNext({ card: null })).toBe("poll");
  });
});

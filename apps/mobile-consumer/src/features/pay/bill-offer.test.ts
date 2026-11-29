import {
  billLeftCents,
  billOfferErrorLine,
  billOfferRequestId,
  billOfferWords,
  firstShow,
  payLabel,
  pickBillOffer,
  retryBillOffer,
} from "./bill-offer";

// MX$ prices: Welcome and Small MX$100, Medium MX$1,000, Big MX$10,000.
const catalog = {
  voucher_welcome: { price_cents: 10_000, bonus_cents: 5_000 },
  voucher_200: { price_cents: 10_000, bonus_cents: 1_000 },
  voucher_1000: { price_cents: 100_000, bonus_cents: 15_000 },
  voucher_5000: { price_cents: 1_000_000, bonus_cents: 500_000 },
};
const all = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

const pick = (remainderCents: number, sell = all) => pickBillOffer({ remainderCents, sell, catalog, welcomeUsed: false });

test("the phone reads the shared pick: smallest that covers, at most twice what is left, never Big", () => {
  expect(pick(50_000)?.voucher).toBe("voucher_1000");
  expect(pick(5_000)?.voucher).toBe("voucher_welcome");
  expect(pick(5_000, all.filter((k) => k !== "voucher_welcome"))?.voucher).toBe("voucher_200");
  expect(pick(200_000)).toBeNull();
  expect(pick(2_000_000)).toBeNull();
  expect(pick(0)).toBeNull();
});

test("the retry after place_cap keeps the 2× and no-Big rules", () => {
  expect(retryBillOffer({ remainderCents: 50_000, sell: all, catalog, welcomeUsed: false }, "voucher_1000")).toBeNull();
});

test("what is left is the bill before tip minus the credit applied", () => {
  expect(billLeftCents({ billCents: 50_000, quote: { creditCents: 20_000 } })).toBe(30_000);
  expect(billLeftCents({ billCents: 50_000, quote: { creditCents: 50_000 } })).toBe(0);
});

test("the box's amounts", () => {
  const offer = pick(50_000);
  if (!offer) throw new Error("no offer");
  const words = billOfferWords(offer, "mxn", "Casa");
  expect(words.heading).toBe("Prepay $1,000.00MX here and pay this bill with it");
  expect(words.pays).toBe("$500.00MX pays this bill");
  expect(words.stays).toBe("$500.00MX + $150.00MX bonus stays at Casa for your next visit");
  expect(words.button).toBe("Prepay $1,000.00MX");
  expect(words.bought).toBe("✓ Prepay bought · $500.00MX applied to this bill");
  expect(`${Object.values(words).join(" ")}`).not.toMatch(/voucher|cashback/i);
});

test("the request id is one UUIDv5 per bill, voucher, card and attempt", () => {
  const id = (cardId: string, attempt: number) => billOfferRequestId({ billId: "bill-1", voucher: "voucher_1000", cardId, attempt });
  const a = id("pm_1", 0);
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(id("pm_1", 0)).toBe(a);
  expect(id("pm_2", 1)).not.toBe(a);
});

test("shown is counted once per bill id", () => {
  expect(firstShow("bill-x")).toBe(true);
  expect(firstShow("bill-x")).toBe(false);
  expect(firstShow("bill-y")).toBe(true);
});

test("Pay is locked while a Prepay processes, then reads the tip or Confirm", () => {
  expect(payLabel({ processing: true, bought: false, owedCents: 5_000, currency: "mxn" })).toBe("Your Prepay is processing");
  expect(payLabel({ processing: false, bought: true, owedCents: 5_000, currency: "mxn" })).toBe("Pay $50.00MX");
  expect(payLabel({ processing: false, bought: true, owedCents: 0, currency: "mxn" })).toBe("Confirm");
  expect(payLabel({ processing: false, bought: false, owedCents: 5_000, currency: "mxn" })).toBeNull();
});

test("the error lines", () => {
  expect(billOfferErrorLine("place_cap")).toBe("This place's Prepay limit is reached.");
  expect(billOfferErrorLine("welcome_first")).toBe("Buy Welcome first.");
  expect(billOfferErrorLine("price_changed", "$1,100.00MX")).toBe("The price changed: $1,100.00MX.");
  expect(billOfferErrorLine("declined")).toBe("Your card was declined. Pay this bill by card.");
  expect(billOfferErrorLine("expired")).toBe("We couldn't confirm your Prepay. Pay by card; if it lands, it stays as credits.");
  expect(billOfferErrorLine("credited")).toBe("Your Prepay went through; credits applied.");
  expect(billOfferErrorLine("bill_expired")).toBe("This bill expired; your waiter will resend it. Your Prepay is safe.");
});

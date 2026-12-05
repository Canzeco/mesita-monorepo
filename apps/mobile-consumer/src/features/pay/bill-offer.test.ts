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
  expect(words.heading).toBe("Buy credits for MX$1,000 here and pay this bill with it");
  expect(words.pays).toBe("MX$500 pays this bill");
  expect(words.stays).toBe("MX$500 + MX$150 bonus stays at Casa for your next visit");
  expect(words.button).toBe("Buy Credits MX$1,000");
  expect(words.bought).toBe("✓ Credits bought · MX$500 applied to this bill");
  expect(`${Object.values(words).join(" ")}`).not.toMatch(/prepay|voucher|cashback/i);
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
  expect(payLabel({ processing: true, bought: false, owedCents: 5_000, currency: "mxn" })).toBe("Your credit purchase is processing");
  expect(payLabel({ processing: false, bought: true, owedCents: 5_000, currency: "mxn" })).toBe("Pay MX$50");
  expect(payLabel({ processing: false, bought: true, owedCents: 0, currency: "mxn" })).toBe("Confirm");
  expect(payLabel({ processing: false, bought: false, owedCents: 5_000, currency: "mxn" })).toBeNull();
});

test("the error lines", () => {
  expect(billOfferErrorLine("place_cap")).toBe("This place's credit limit is reached.");
  expect(billOfferErrorLine("welcome_first")).toBe("Buy Welcome first.");
  expect(billOfferErrorLine("price_changed", "MX$1,100")).toBe("The price changed: MX$1,100.");
  expect(billOfferErrorLine("declined")).toBe("Your card was declined. Pay this bill by card.");
  expect(billOfferErrorLine("expired")).toBe("We couldn't confirm your credit purchase. Pay by card; if it lands, it stays as credits.");
  expect(billOfferErrorLine("credited")).toBe("Your credit purchase went through; credits applied.");
  expect(billOfferErrorLine("bill_expired")).toBe("This bill expired; your waiter will resend it. Your credit purchase is safe.");
});

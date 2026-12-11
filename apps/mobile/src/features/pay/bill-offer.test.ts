import {
  billLeftCents,
  billOfferErrorLine,
  billOfferRequestId,
  billOfferWords,
  buyAnswerLost,
  buyUntilAnswered,
  endPrepay,
  firstShow,
  openPrepays,
  payLabel,
  pickBillOffer,
  retryBillOffer,
} from "./bill-offer";

// MX$ prices (MESITA-6667): Welcome and Small MX$200, Big MX$2,000; Medium
// (MX$1,000) keeps its line and is off sale.
const catalog = {
  voucher_welcome: { price_cents: 20_000, bonus_cents: 10_000 },
  voucher_200: { price_cents: 20_000, bonus_cents: 2_000 },
  voucher_1000: { price_cents: 100_000, bonus_cents: 20_000 },
  voucher_5000: { price_cents: 200_000, bonus_cents: 40_000 },
};
const all = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

const pick = (remainderCents: number, sell = all) => pickBillOffer({ remainderCents, sell, catalog, welcomeUsed: false });

test("the phone reads the shared pick: smallest that covers, at most twice what is left, Small or Big, never Medium", () => {
  expect(pick(150_000)?.voucher).toBe("voucher_5000");
  expect(pick(15_000)?.voucher).toBe("voucher_200"); // never Welcome (MESITA-6212)
  expect(pick(15_000, all.filter((k) => k !== "voucher_welcome"))?.voucher).toBe("voucher_200");
  // MX$500 left: Small does not cover, Big is over twice; Medium is off sale (MESITA-6667).
  expect(pick(50_000)).toBeNull();
  expect(pick(2_000_000)).toBeNull();
  expect(pick(0)).toBeNull();
});

test("the retry after place_cap keeps the 2× rule and never offers Medium", () => {
  expect(retryBillOffer({ remainderCents: 15_000, sell: all, catalog, welcomeUsed: false }, "voucher_200")).toBeNull();
  expect(retryBillOffer({ remainderCents: 150_000, sell: all, catalog, welcomeUsed: false }, "voucher_5000")).toBeNull();
});

test("what is left is the bill before tip minus the credit applied", () => {
  expect(billLeftCents({ billCents: 50_000, quote: { creditCents: 20_000 } })).toBe(30_000);
  expect(billLeftCents({ billCents: 50_000, quote: { creditCents: 50_000 } })).toBe(0);
});

test("the box's amounts", () => {
  const offer = pick(150_000);
  if (!offer) throw new Error("no offer");
  const words = billOfferWords(offer, "mxn", "Casa");
  expect(words.heading).toBe("Buy credits for MX$2,000 here and pay this bill with it");
  expect(words.pays).toBe("MX$1,500 pays this bill");
  expect(words.stays).toBe("MX$500 + MX$400 bonus stays at Casa for your next visit");
  expect(words.button).toBe("Buy Credits MX$2,000");
  expect(words.bought).toBe("✓ Credits bought · MX$1,500 applied to this bill");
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
  expect(billOfferErrorLine("price_changed", "MX$1,100")).toBe("The price changed: MX$1,100.");
  expect(billOfferErrorLine("declined")).toBe("Your card was declined. Pay this bill by card.");
  expect(billOfferErrorLine("expired")).toBe("We couldn't confirm your credit purchase. Pay by card; if it lands, it stays as credits.");
  expect(billOfferErrorLine("credited")).toBe("Your credit purchase went through; credits applied.");
  expect(billOfferErrorLine("bill_expired")).toBe("This bill expired; your waiter will resend it. Your credit purchase is safe.");
});

// ── Money (MESITA-5993): a lost answer is never a decline, and a Prepay ends once ──

describe("a bill Prepay buy whose answer is lost", () => {
  const lost = (err: unknown) => buyAnswerLost((err as { status: number | null }).status, (err as { code: string | null }).code);
  const noWait = () => Promise.resolve();

  test("no answer, a 5xx, an unreadable answer and in_progress are lost; a 4xx is the server's refusal", () => {
    expect(buyAnswerLost(null, "network")).toBe(true);
    expect(buyAnswerLost(null, "timeout")).toBe(true);
    expect(buyAnswerLost(502, "card_failed")).toBe(true);
    expect(buyAnswerLost(500, "http_500")).toBe(true);
    expect(buyAnswerLost(409, "in_progress")).toBe(true);
    expect(buyAnswerLost(402, "card_declined")).toBe(false);
    expect(buyAnswerLost(409, "place_cap")).toBe(false);
  });

  test("is sent again under the same request id until its purchase answers", async () => {
    const ids: string[] = [];
    const answers = [{ status: null, code: "network" }, { status: 502, code: "stripe_unreachable" }];
    const end = await buyUntilAnswered({
      send: async () => {
        ids.push("req-1");
        const next = answers.shift();
        if (next) throw next;
        return { purchaseId: "p-1" };
      },
      lost,
      sleep: noWait,
    });
    expect(end).toEqual({ end: "answer", answer: { purchaseId: "p-1" } });
    expect(ids).toEqual(["req-1", "req-1", "req-1"]);
  });

  test("stops at the server's refusal, and gives up as lost (never declined) when every try is lost", async () => {
    let sent = 0;
    const refusal = { status: 402, code: "card_declined" };
    expect(
      await buyUntilAnswered({
        send: async () => {
          sent += 1;
          throw refusal;
        },
        lost,
        sleep: noWait,
      }),
    ).toEqual({ end: "refused", err: refusal });
    expect(sent).toBe(1);
    const gone = { status: null, code: "timeout" };
    expect(await buyUntilAnswered({ send: () => Promise.reject(gone), lost, tries: 3, sleep: noWait })).toEqual({ end: "lost", err: gone });
  });
});

describe("a bill Prepay ends once", () => {
  test("only paid, failed or expired end it, only for the purchase still open", () => {
    openPrepays.set("place-a", { purchaseId: "p-1", startedAt: 0, voucher: "voucher_200", partCents: 5_000 });
    expect(endPrepay("place-a", "p-1", "processing")).toBeNull();
    expect(endPrepay("place-a", "p-1", "unknown")).toBeNull();
    expect(endPrepay("place-a", "p-old", "paid")).toBeNull();
    expect(openPrepays.get("place-a")?.purchaseId).toBe("p-1");
    expect(endPrepay("place-a", "p-1", "paid")?.partCents).toBe(5_000);
    expect(openPrepays.get("place-a")).toBeNull();
  });

  test("concurrent: the poll and the read after the card's answer both land paid, and only one finishes it", async () => {
    openPrepays.set("place-b", { purchaseId: "p-2", startedAt: 0, voucher: "voucher_200", partCents: 7_000 });
    const finished: number[] = [];
    const read = (status: string) => Promise.resolve(status).then((s) => {
      const open = endPrepay("place-b", "p-2", s);
      if (open) finished.push(open.partCents);
    });
    await Promise.all([read("paid"), read("paid")]);
    expect(finished).toEqual([7_000]);
  });
});

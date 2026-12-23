import { EdgeError } from "@/lib/edge";

import type { PrepayCardStep } from "./voucher-api";
import { CARD_REPLAYS, payCardBill } from "./card-charge";

// MESITA-6785 (money): the same Pay is sent again until its answer is known.

const step = (status: string): { card: PrepayCardStep } => ({ card: { status, payment_intent_id: "pi_1", client_secret: "secret", stripe_account: null, publishable_key: null } });
const err = (kind: "refusal" | "network" | "server", code: string, status: number | null) =>
  new EdgeError({ fn: "consumer-bill-answer", kind, retry: "safe", code, status, message: "said", body: {}, requestId: null });
const offline = err("network", "network", null);

function run(answers: (Error | { card: PrepayCardStep | null })[], bank: () => Promise<void> = async () => undefined) {
  let n = 0;
  const bankCheck = jest.fn(bank);
  const send = jest.fn(async () => {
    const a = answers[Math.min(n++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return a;
  });
  return { send, bankCheck, end: payCardBill({ send, bankCheck, sleep: async () => undefined }) };
}

test("paid or still at the bank: one send, then the bill's read", async () => {
  for (const s of ["succeeded", "processing"]) {
    const r = run([step(s)]);
    expect(await r.end).toEqual({ end: "sent" });
    expect(r.send).toHaveBeenCalledTimes(1);
  }
});

test("a lost answer is sent again and finds the payment", async () => {
  const r = run([offline, err("server", "http_504", 504), step("succeeded")]);
  expect(await r.end).toEqual({ end: "sent" });
  expect(r.send).toHaveBeenCalledTimes(3);
});

test("never answered: three more tries, then lost", async () => {
  const r = run([offline]);
  expect(await r.end).toEqual({ end: "lost", code: "network" });
  expect(r.send).toHaveBeenCalledTimes(1 + CARD_REPLAYS);
});

test("the bank said no: the same Pay asked again answers the decline", async () => {
  const r = run([step("requires_action"), err("refusal", "card_declined", 409)], async () => {
    throw new Error("Canceled");
  });
  expect(await r.end).toEqual({ end: "refused", code: "card_declined", line: "said" });
});

test("the bank's check was left open: it can be continued, and opens once per tap", async () => {
  const r = run([step("requires_action")]);
  expect(await r.end).toEqual({ end: "check" });
  expect(r.bankCheck).toHaveBeenCalledTimes(1);
});

test("the waiter took it, or the bill changed: the bill is read", async () => {
  expect(await run([err("refusal", "received", 409)]).end).toEqual({ end: "read", code: "received" });
  expect(await run([offline, err("refusal", "quote_changed", 409)]).end).toEqual({ end: "read", code: "quote_changed" });
});

test("after a lost answer, a closed door is no proof that nothing was charged", async () => {
  expect((await run([offline, err("refusal", "card_off", 409)]).end).end).toBe("lost");
  expect(await run([err("refusal", "card_off", 409)]).end).toEqual({ end: "refused", code: "card_off", line: "said" });
});

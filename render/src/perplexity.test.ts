import assert from "node:assert/strict";
import test from "node:test";
import { CostLedger, inStep, PERPLEXITY_CALL_FALLBACK_USD } from "./cost.ts";
import { callAgent } from "./perplexity.ts";

const base = { apiKey: "k", input: "i", instructions: "x", preset: "fast-search", maxSteps: 1, schema: {}, tag: "scout" };

test("a Perplexity call that times out after sending is charged the estimate", async () => {
  const ledger = new CostLedger();
  const hangs = ((_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as typeof fetch;
  const got = await inStep(ledger, "serp", () => callAgent({ ...base, fetchImpl: hangs, timeoutMs: 10 }));
  assert.equal(got, null);
  assert.equal(ledger.totalUsd(), PERPLEXITY_CALL_FALLBACK_USD);
  assert.match(ledger.charges[0].basis, /timeout, estimated/);
});

test("a Perplexity call refused before it ran is not charged", async () => {
  const ledger = new CostLedger();
  const refused = (async () => new Response("no", { status: 500 })) as typeof fetch;
  await inStep(ledger, "serp", () => callAgent({ ...base, fetchImpl: refused }));
  assert.equal(ledger.totalUsd(), 0);
});

test("a Perplexity call that fails to connect is not charged", async () => {
  const ledger = new CostLedger();
  const down = (async () => {
    throw new Error("ECONNRESET");
  }) as typeof fetch;
  await inStep(ledger, "serp", () => callAgent({ ...base, fetchImpl: down }));
  assert.equal(ledger.totalUsd(), 0);
});

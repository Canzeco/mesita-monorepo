// The Pay button's request ids (MESITA-7133). What must never happen: a retry
// after a lost answer that asks for a second payment, a request that fails
// and stops or hides the rows after it, or an amount that is not the one shown.

import { describe, expect, it } from "vitest";
import type { PayoutItem, PayPress, PayResult } from "./actions";
import { PER_REQUEST, pressPay } from "./press";
import { outcomeWords, pickedTotals } from "./words";

const item = (n: number, over: Partial<PayoutItem> = {}): PayoutItem => ({
  key: `refund:${n}`,
  stands: "ready",
  consumer_id: `guest-${n}`,
  name: `Guest ${n}`,
  code: null,
  amount_cents: 1_000 * n,
  currency: "mxn",
  owed_back_cents: 0,
  at: null,
  why: null,
  can: ["pay"],
  payout_id: null,
  refund_id: `refund-${n}`,
  account: null,
  ...over,
});
const answer = (p: PayPress, code: string | null = null): PayResult => ({
  request_id: p.request_id,
  ok: code === null,
  code,
  amount_cents: null,
  payout_id: null,
  failure_code: null,
  payable_at: null,
});

describe("pressPay", () => {
  it("keeps a row's id while its answer is unknown, and starts a new one after a clear answer", async () => {
    const ids = new Map<string, string>();
    let made = 0;
    const press = async (row: PayoutItem, code: string | null | "lost") => {
      let sent!: PayPress;
      const [o] = await pressPay("refunds", [row], ids, async (_page, rows) => {
        sent = rows[0];
        if (code === "lost") throw new Error("offline");
        return { ok: true, results: rows.map((p) => answer(p, code)) };
      }, () => `id-${++made}`);
      return [sent.request_id, o.result.code];
    };
    expect(await press(item(1), "lost")).toEqual(["id-1", "no_answer"]);
    expect(await press(item(1), "failed")).toEqual(["id-1", "failed"]);
    expect(await press(item(1), "stripe")).toEqual(["id-1", "stripe"]);
    expect(await press(item(1), "changed")).toEqual(["id-1", "changed"]);
    expect(await press(item(1), "stripe")).toEqual(["id-2", "stripe"]);
    // Staff try a failed payment again on purpose: that is a new payment.
    expect(await press(item(1, { stands: "problem", can: ["pay", "cancel"] }), null)).toEqual(["id-3", null]);
    expect(ids.size).toBe(0);
  });

  it("sends every row once with the amount shown, and a lost request never stops the next rows", async () => {
    const rows = Array.from({ length: PER_REQUEST * 2 + 1 }, (_, i) => item(i + 1));
    const ids = new Map<string, string>();
    const sent: PayPress[][] = [];
    const out = await pressPay("refunds", rows, ids, async (_page, part) => {
      sent.push(part);
      if (sent.length === 1) throw new Error("offline");
      return { ok: true, results: part.map((p) => answer(p)) };
    });
    expect(sent.map((s) => s.length)).toEqual([PER_REQUEST, PER_REQUEST, 1]);
    expect(sent.flat().map((p) => p.expected_cents)).toEqual(rows.map((r) => r.amount_cents));
    expect(new Set(sent.flat().map((p) => p.request_id)).size).toBe(rows.length);
    expect(out.map((o) => o.result.ok)).toEqual(rows.map((_, i) => i >= PER_REQUEST));
    expect(ids.size).toBe(PER_REQUEST);
  });
});

it("the confirm counts people once and never adds two currencies; a changed amount says the new one", () => {
  const rows = [item(1), item(2), item(1, { currency: "usd", refund_id: null, amount_cents: 500 })];
  expect(pickedTotals(rows)).toEqual({ people: 2, lines: ["MX$30 to 2 people", "US$5 to 1 person"] });
  const result = { ...answer({ request_id: "x", expected_cents: 1, refund_id: "r" }, "changed"), amount_cents: 2_500 };
  expect(outcomeWords({ row: rows[0], result })).toContain("MX$25");
});

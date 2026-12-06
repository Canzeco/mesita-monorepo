// Money (MESITA-5993): a bill Prepay buy whose answer is lost is never a
// decline. It is sent again under the same request id (the server never
// charges one id twice), and only the server's refusal stops it.
import { describe, expect, it } from "vitest";
import { isServerAnswer } from "@/lib/api/wallet";
import { buyUntilAnswered } from "@/lib/bill-offer";

const lost = (err: unknown) => {
  const e = err as { status: number | null; code: string | null };
  return !isServerAnswer(e.status, e.code);
};
const noWait = () => Promise.resolve();

describe("buyUntilAnswered", () => {
  it("sends the same request id again until its purchase answers", async () => {
    const ids: string[] = [];
    const answers = [{ status: null, code: null }, { status: 409, code: "in_progress" }];
    const end = await buyUntilAnswered({
      send: async () => {
        ids.push("req-1");
        const next = answers.shift();
        if (next) throw next;
        return { purchase_id: "p-1" };
      },
      lost,
      sleep: noWait,
    });
    expect(end).toEqual({ end: "answer", answer: { purchase_id: "p-1" } });
    expect(ids).toEqual(["req-1", "req-1", "req-1"]);
  });

  it("stops at the server's refusal after one send", async () => {
    let sent = 0;
    const refusal = { status: 402, code: "card_declined" };
    const end = await buyUntilAnswered({
      send: async () => {
        sent += 1;
        throw refusal;
      },
      lost,
      sleep: noWait,
    });
    expect(end).toEqual({ end: "refused", err: refusal });
    expect(sent).toBe(1);
  });

  it("gives up as lost, never declined, when every try lost its answer", async () => {
    const gone = { status: 502, code: "stripe_unreachable" };
    expect(await buyUntilAnswered({ send: () => Promise.reject(gone), lost, tries: 3, sleep: noWait })).toEqual({ end: "lost", err: gone });
  });
});

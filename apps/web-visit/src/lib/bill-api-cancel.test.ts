import { beforeEach, describe, expect, it, vi } from "vitest";

// MESITA-5808 (data: what a cancel stores): every cancel from the waiter's
// page carries a reason, and only "other" carries a note.
const sent: Record<string, unknown>[] = [];
vi.mock("./visit-api", () => ({
  post: async (_name: string, body: Record<string, unknown>) => {
    sent.push(body);
    return { res: { ok: true, status: 200 }, data: { ok: true, outcome: "cancelled" } };
  },
}));

const { closeBill } = await import("./bill-api");
const staff = { place_id: "p", staff_token: "t" };

describe("closeBill", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it("always sends the reason with the cancel", async () => {
    await closeBill(staff, "b", { reason: "wrong_amount" });
    expect(sent).toEqual([{ place_id: "p", staff_token: "t", bill_id: "b", action: "cancel", reason: "wrong_amount" }]);
  });

  it("sends the note with other, trimmed, and none when it is blank", async () => {
    await closeBill(staff, "b", { reason: "other", note: "  card  machine down " });
    await closeBill(staff, "b", { reason: "other", note: "   " });
    expect(sent.map((b) => [b.reason, b.note])).toEqual([["other", "card machine down"], ["other", undefined]]);
  });

  it("drops a note on any reason but other", async () => {
    await closeBill(staff, "b", { reason: "guest_left", note: "x" });
    expect("note" in sent[0]).toBe(false);
  });
});

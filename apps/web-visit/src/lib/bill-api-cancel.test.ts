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

const { clipNote, closeBill } = await import("./bill-api");
const { WAITER_CANCEL_NOTE_MAX } = await import("@mesita/place-profile/lib/ticket-catalog");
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

  // MESITA-5938: the field counts as the server does (code points), so a
  // note at the limit is sent whole and none past it is typed.
  it("takes a note of the server's limit in characters, emoji included", async () => {
    const full = "😀".repeat(WAITER_CANCEL_NOTE_MAX);
    expect(clipNote(full)).toBe(full);
    expect(clipNote(full + "é")).toBe(full);
    expect([...clipNote("é".repeat(WAITER_CANCEL_NOTE_MAX + 5))].length).toBe(WAITER_CANCEL_NOTE_MAX);
    await closeBill(staff, "b", { reason: "other", note: full });
    expect(sent[0].note).toBe(full);
  });

  it("drops a note on any reason but other", async () => {
    await closeBill(staff, "b", { reason: "guest_left", note: "x" });
    expect("note" in sent[0]).toBe(false);
  });
});

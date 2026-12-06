// MESITA-5113: the guest-hint warning. The phone's Offers button opens this
// page with `?appGuest=<its signed-in guest>`; a charge warns first when the
// web's own signed-in guest is someone else, never when either side is
// signed out (both null, or one null, is not a mismatch).
import { describe, expect, it, vi } from "vitest";

import { createBuyHold, guestHintMismatches } from "../guest-hint";

describe("guestHintMismatches", () => {
  it("is false when the two guests are the same", () => {
    expect(guestHintMismatches("g1", "g1")).toBe(false);
  });

  it("is true when the web guest differs from the phone's hint", () => {
    expect(guestHintMismatches("g1", "g2")).toBe(true);
  });

  it("is false signed out on the web, whatever the phone's hint says", () => {
    expect(guestHintMismatches(null, "g2")).toBe(false);
  });

  it("is false with no hint from the phone", () => {
    expect(guestHintMismatches("g1", null)).toBe(false);
  });

  it("is false with neither side known", () => {
    expect(guestHintMismatches(null, null)).toBe(false);
  });
});

// MESITA-6058: the warning holds the charge. The Offers pane awaits the held
// promise, so it shows the receipt of the purchase Continue ran, keeps Pay
// busy until then, and a double answer never charges twice.
type Outcome = "paid" | "failed" | "bank_declined";

describe("createBuyHold", () => {
  it("answers the held promise with the purchase Continue ran", async () => {
    const hold = createBuyHold<Outcome>("failed");
    const held = hold.hold();
    const buy = vi.fn(async (): Promise<Outcome> => "paid");
    hold.confirm(buy);
    await expect(held).resolves.toBe("paid");
    expect(buy).toHaveBeenCalledTimes(1);
  });

  it("stays open while the charge runs, so Pay stays busy", async () => {
    const hold = createBuyHold<Outcome>("failed");
    let answered = false;
    const held = hold.hold().then((o) => {
      answered = true;
      return o;
    });
    let bank: (o: Outcome) => void = () => {};
    hold.confirm(() => new Promise<Outcome>((r) => (bank = r)));
    await Promise.resolve();
    await Promise.resolve();
    expect(answered).toBe(false);
    bank("bank_declined");
    await expect(held).resolves.toBe("bank_declined");
  });

  it("answers failed on Cancel and never charges", async () => {
    const hold = createBuyHold<Outcome>("failed");
    const held = hold.hold();
    const buy = vi.fn(async (): Promise<Outcome> => "paid");
    hold.cancel();
    hold.confirm(buy);
    await expect(held).resolves.toBe("failed");
    expect(buy).not.toHaveBeenCalled();
  });

  it("charges once when Continue is pressed twice at the same moment", async () => {
    const hold = createBuyHold<Outcome>("failed");
    const held = hold.hold();
    const buy = vi.fn(async (): Promise<Outcome> => "paid");
    hold.confirm(buy);
    hold.confirm(buy);
    await expect(held).resolves.toBe("paid");
    expect(buy).toHaveBeenCalledTimes(1);
  });

  it("a second hold answers the first failed; only the second is charged", async () => {
    const hold = createBuyHold<Outcome>("failed");
    const first = hold.hold();
    const second = hold.hold();
    const buy = vi.fn(async (): Promise<Outcome> => "paid");
    hold.confirm(buy);
    await expect(first).resolves.toBe("failed");
    await expect(second).resolves.toBe("paid");
    expect(buy).toHaveBeenCalledTimes(1);
  });

  it("answers failed when the purchase throws", async () => {
    const hold = createBuyHold<Outcome>("failed");
    const held = hold.hold();
    hold.confirm(() => Promise.reject(new Error("network")));
    await expect(held).resolves.toBe("failed");
  });
});

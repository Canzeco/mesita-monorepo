import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({ setPlaceOffer: vi.fn() }));

import { offerNote, offerNoteRefusal } from "./PlaceActions";

const offers = (o: Partial<{ vouchers_off: boolean; pay_off: boolean; note: string | null }>) => ({
  vouchers_off: false,
  pay_off: false,
  by_email: null,
  at: null,
  note: null,
  ...o,
});

// Switching a place's sales off stops money at the place (MESITA-5724): the
// note saying why is asked for before the call (the server refuses one
// without, note_required, MESITA-5557).
describe("offerNoteRefusal", () => {
  it("refuses switching off with an empty or blank note", () => {
    expect(offerNoteRefusal(true, "")).toMatch(/note/i);
    expect(offerNoteRefusal(true, " \n\t")).toMatch(/note/i);
  });

  it("lets switching off with a note through, and switching on with none", () => {
    expect(offerNoteRefusal(true, "Chargebacks under review.")).toBeNull();
    expect(offerNoteRefusal(false, "")).toBeNull();
  });
});

// The server keeps one stamp for the place's last write to either switch, so
// turning one back on must not wipe the reason the other stays off.
describe("offerNote", () => {
  it("sends the written note when switching off", () => {
    expect(offerNote("vouchers", true, "  Fraud check. ", offers({}))).toBe("Fraud check.");
  });

  it("carries the standing note when the other switch stays off", () => {
    const both = offers({ vouchers_off: true, pay_off: true, note: "Fraud check." });
    expect(offerNote("vouchers", false, "", both)).toBe("Fraud check.");
    expect(offerNote("pay", false, "", both)).toBe("Fraud check.");
  });

  it("sends no note when switching the last one back on", () => {
    expect(offerNote("vouchers", false, "", offers({ vouchers_off: true, note: "Fraud check." }))).toBeNull();
  });
});

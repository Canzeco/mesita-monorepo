import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({ setPlaceOffer: vi.fn(), closePlace: vi.fn(), readClosureStatement: vi.fn() }));

import { closeNoteRefusal } from "./ClosePlace";
import { csvCell, guestName, statementCsv } from "./PlaceStatement";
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

// Closing a place stops its sales (MESITA-5735): the note saying why is asked
// for before the call (the server refuses one without, note_required).
describe("closeNoteRefusal", () => {
  it("refuses an empty or blank note and lets a written one through", () => {
    expect(closeNoteRefusal("")).toMatch(/note/i);
    expect(closeNoteRefusal("  \n")).toMatch(/note/i);
    expect(closeNoteRefusal("Closed for good.")).toBeNull();
  });
});

// The statement is what the place owes Mesita (MESITA-5735): the CSV holds
// the screen's rows and its total, the outstanding the row shows.
describe("statementCsv", () => {
  const base = {
    place_id: "p1",
    place_name: "Tacos, Inc.",
    currency: "MXN",
    closed_at: null,
    closed_note: null,
  };
  const guest = (id: string | null, first: string | null, last: string | null, cents: number, gift = 0) => ({
    consumer_id: id,
    first_name: first,
    last_name: last,
    balance_cents: cents,
    ledger_cents: cents - gift,
    open_gift_cents: gift,
  });

  it("lists every guest and a total that is the outstanding", () => {
    const csv = statementCsv({
      ...base,
      owed_cents: 115050,
      in_flight_cents: 0,
      outstanding_cents: 115050,
      guests: [guest("c1", "Ana", "López, Jr.", 100000, 2000), guest("c2", null, null, 15000), guest(null, null, null, 50)],
    });
    expect(csv.trim().split("\n")).toEqual([
      "Guest,Balance (MXN),Of which open gifts (MXN)",
      '"Ana López, Jr.",1000.00,20.00',
      "No name yet,150.00,0.00",
      "Deleted account,0.50,0.00",
      "Total outstanding,1150.50,",
    ]);
  });

  it("shows purchases in flight apart, so the rows plus them make the total", () => {
    const csv = statementCsv({ ...base, owed_cents: 1000, in_flight_cents: 500, outstanding_cents: 1500, guests: [guest("c1", "Ana", null, 1000)] });
    expect(csv).toContain("Purchases still being paid (not owed yet),5.00,");
    expect(csv).toContain("Total outstanding,15.00,");
  });

  it("reads 0.00 and no guest rows for a place that owes nothing", () => {
    const csv = statementCsv({ ...base, owed_cents: 0, in_flight_cents: 0, outstanding_cents: 0, guests: [] });
    expect(csv.trim().split("\n")).toEqual(["Guest,Balance (MXN),Of which open gifts (MXN)", "Total outstanding,0.00,"]);
  });

  it("never lets a typed name run as a spreadsheet formula, and keeps negative amounts numbers", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("+1,2")).toBe("\"'+1,2\"");
    expect(csvCell("-20.00")).toBe("-20.00");
    expect(csvCell("Ana")).toBe("Ana");
  });
});

describe("guestName", () => {
  it("names a guest as the console names a consumer, never more", () => {
    expect(guestName({ consumer_id: "c", first_name: " Ana ", last_name: "López" })).toBe("Ana López");
    expect(guestName({ consumer_id: "c", first_name: "", last_name: null })).toBe("No name yet");
    expect(guestName({ consumer_id: null, first_name: "Ana", last_name: null })).toBe("Deleted account");
  });
});

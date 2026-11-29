// MESITA-5145: the bill receipt's credit lines. "Paid with your credits" is the
// tab's credits applied, whatever the credit's source; what stays reads its
// next bonus in the place's timezone, "landed" once its time has passed.
import { describe, expect, it } from "vitest";
import { billCreditLines } from "@/lib/ticket-rows";

const base = { currency: "mxn", placeName: "Probe", now: new Date("2026-11-28T18:00:00Z") };

describe("billCreditLines", () => {
  it("names the tab's credits applied, and nothing when credit paid none", () => {
    expect(billCreditLines({ ...base, creditCents: 50_000, leftCents: null })).toEqual({ paid: "Paid with your credits: $500.00MX", left: null });
    expect(billCreditLines({ ...base, creditCents: 0, leftCents: 50_000 })).toBeNull();
  });

  it("says what stays and when the bonus lands, in the place's timezone", () => {
    const lines = billCreditLines({ ...base, creditCents: 50_000, leftCents: 50_000, pendingCents: 15_000, nextBonusAt: "2026-11-28T21:00:00Z", timeZone: "America/Mexico_City" });
    expect(lines?.left).toBe("Left at Probe: $500.00MX · +$150.00MX lands at 15:00");
    const landed = billCreditLines({ ...base, creditCents: 50_000, leftCents: 65_000, pendingCents: 15_000, nextBonusAt: "2026-11-28T17:00:00Z", morePending: true });
    expect(landed?.left).toBe("Left at Probe: $650.00MX · +$150.00MX landed · more pending");
  });
});

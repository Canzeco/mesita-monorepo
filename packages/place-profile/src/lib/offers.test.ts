// MESITA-5602: the voucher ticket says which credit can be spent now. A part
// read as available while the server still holds it is a wrong balance.
import { describe, expect, it } from "vitest";
import { bonusWaitSec, bonusWaitWords, offerSlides, prepayRowWords, voucherParts } from "./offers";
import { moneyLabel } from "./money";

const now = new Date("2026-12-04T21:40:00.000Z");
const base = { paidCents: 100_000, paidPending: false, bonusCents: 15_000, currency: "mxn" };

describe("voucherParts", () => {
  it("paid is available now; the bonus waits for its release time", () => {
    const v = voucherParts({ ...base, bonusPending: true, bonusAt: "2026-12-05T00:40:00.000Z" }, { now, timeZone: "America/Mexico_City" });
    expect(v?.parts.map((p) => [p.amount, p.words, p.available])).toEqual([
      ["MX$1,000", "Available now", true],
      ["+MX$150", "Available at 18:40", false],
    ]);
    expect(v?.parts[1].releaseAt).toBe("2026-12-05T00:40:00.000Z");
    expect(v?.total).toBe("MX$1,150");
  });

  it("the bonus reads available once the server released it", () => {
    const v = voucherParts({ ...base, bonusPending: false, bonusAt: "2026-12-05T00:40:00.000Z" }, { now });
    expect(v?.parts[1]).toMatchObject({ words: "Available", available: true, releaseAt: null });
  });

  it("a bonus still held after its time is not called available", () => {
    const v = voucherParts({ ...base, bonusPending: true, bonusAt: "2026-12-04T21:00:00.000Z" }, { now });
    expect(v?.parts[1]).toMatchObject({ words: "Available soon", available: false, releaseAt: null });
  });

  it("a card still going through is not available; no bonus, no parts", () => {
    expect(voucherParts({ ...base, paidPending: true, bonusPending: true }, { now })?.parts[0]).toMatchObject({ words: "Processing", available: false });
    expect(voucherParts({ ...base, bonusCents: 0, bonusPending: false }, { now })).toBeNull();
  });
});

// MESITA-5937: the purchase confirm says "Bonus, now" or "Bonus, lands …"
// from the rounded wait, so a wait under half a second never reads "lands now".
describe("bonusWaitSec", () => {
  it("rounds the wait the words say: under a minute is now", () => {
    expect(bonusWaitSec(0.4)).toBe(0);
    expect(bonusWaitWords(0.4)).toBe("now");
    expect(bonusWaitSec(0.6)).toBe(0);
    expect(bonusWaitSec(59)).toBe(0);
    expect(bonusWaitSec(60)).toBe(60);
    expect(bonusWaitSec(-5)).toBe(0);
    expect(bonusWaitSec(null)).toBe(3 * 60 * 60);
  });
});

// MESITA-6146: the Wallet card's Buy Credits button is this slide; the server
// sends the percent (consumer-wallet-get), and without it there is no offer.
describe("offerSlides", () => {
  it("is one Prepay slide at the server's percent, and none without one", () => {
    const [slide] = offerSlides({ sell: ["voucher_5000"], voucher_pct: { voucher_5000: 20 } });
    expect([slide?.key, slide?.bonus, slide?.voucher]).toEqual(["prepay", 20, "voucher_5000"]);
    expect(offerSlides({ sell: ["voucher_5000"] })).toEqual([]);
    // Medium is off sale (MESITA-6667): it is never the slide.
    expect(offerSlides({ sell: ["voucher_1000"], voucher_pct: { voucher_1000: 20 } })).toEqual([]);
  });
});

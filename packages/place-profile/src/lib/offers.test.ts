import { describe, expect, it } from "vitest";
import { bonusWaitSec, bonusWaitWords, offerSlides } from "./offers";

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
  });
});

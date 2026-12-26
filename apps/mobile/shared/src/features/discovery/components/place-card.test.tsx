import type { CatalogPlace } from "../model";
import { cardBonusesOf } from "../model";

const PLACE: CatalogPlace = {
  id: "a", slug: null, name: "Pinto", category: "Bar", photo: null, priceLevel: 2,
  hours: null, timezone: null, distanceKm: 0.31, isPremier: true, isAd: false, lat: null, lng: null,
};
const offers = { sell: ["voucher_5000"], voucher_pct: { voucher_5000: 20 } };

const both = { ...offers, bid_pct: 50 };

test("a card's one bonus is the best voucher bonus on sale: no Bid, no Pay box (MESITA-7659, MESITA-7775)", () => {
  expect(cardBonusesOf({ ...PLACE, offers })).toEqual([{ key: "buy", pct: 20 }]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: ["voucher_200", "voucher_5000"], voucher_pct: { voucher_5000: 20, voucher_200: 10 } } })).toEqual([{ key: "buy", pct: 20 }]);
  // A place that takes bids: Bid is a choice inside Buy Credits, never a card's button.
  expect(cardBonusesOf({ ...PLACE, offers: both })).toEqual([{ key: "buy", pct: 20 }]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: [], bid_pct: 50 } })).toEqual([]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: [] } })).toEqual([]);
  expect(cardBonusesOf({ ...PLACE, googleOnly: true, offers: both })).toEqual([]);
});

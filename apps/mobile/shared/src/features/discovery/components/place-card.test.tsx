import { render } from "@testing-library/react-native";

import type { CatalogPlace } from "../model";
import { cardBonusesOf } from "../model";
import { PlaceCard } from "./place-card";
import { SearchCard } from "./search-card";

const PLACE: CatalogPlace = {
  id: "a", slug: null, name: "Pinto", category: "Bar", photo: null, priceLevel: 2, rating: 4.4, reviews: 2150,
  hours: null, timezone: null, zone: "Centro", distanceKm: 0.31, isPremier: true, isAd: false, lat: null, lng: null,
};
const nothing = () => undefined;
const offers = { sell: ["voucher_5000"], voucher_pct: { voucher_5000: 20 } };

const both = { ...offers, bid_pct: 50 };

test("a card's bonuses are the best voucher bonus on sale and the bid's start, and there is no Pay box (MESITA-7659)", () => {
  expect(cardBonusesOf({ ...PLACE, offers })).toEqual([{ key: "buy", pct: 20 }]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: ["voucher_200", "voucher_5000"], voucher_pct: { voucher_5000: 20, voucher_200: 10 } } })).toEqual([{ key: "buy", pct: 20 }]);
  expect(cardBonusesOf({ ...PLACE, offers: both })).toEqual([{ key: "buy", pct: 20 }, { key: "bid", pct: 50 }]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: [], bid_pct: 50 } })).toEqual([{ key: "bid", pct: 50 }]);
  expect(cardBonusesOf({ ...PLACE, offers: { sell: [] } })).toEqual([]);
  expect(cardBonusesOf({ ...PLACE, googleOnly: true, offers: both })).toEqual([]);
});

test("the Home card shows only the bonuses the place offers, under a black Reserve (MESITA-7659)", async () => {
  const all = await render(<PlaceCard place={{ ...PLACE, reservable: true, offers: both }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(all.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(all.getByText("+20%")).toBeTruthy();
  // Two share Reserve's column as halves: the label is its first word.
  expect(all.getByText("Buy")).toBeTruthy();
  expect(all.getByText("+50%")).toBeTruthy();
  expect(all.getByText("Bid")).toBeTruthy();
  expect(all.queryByText(/Pay|Cashback|Discounts/)).toBeNull();

  const buyOnly = await render(<PlaceCard place={{ ...PLACE, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(buyOnly.getByText("Buy Bonus")).toBeTruthy();
  expect(buyOnly.queryByTestId("bonus-bid")).toBeNull();
  expect(buyOnly.queryByLabelText("Reserve at Pinto")).toBeNull();

  const none = await render(<PlaceCard place={PLACE} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(none.queryByTestId("bonus-row")).toBeNull();
  expect(none.queryByLabelText("Reserve at Pinto")).toBeNull();
});

test("the Search map card offers what the Home card does, with Premier (MESITA-5171)", async () => {
  const view = await render(
    <SearchCard place={{ ...PLACE, reservable: true, offers: both }} width={360} saved={false} onOpen={nothing} onReserve={nothing} onSave={nothing} onShare={nothing} />,
  );
  expect(view.getByText("★ Premier")).toBeTruthy();
  expect(view.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(view.getByTestId("bonus-buy")).toBeTruthy();
  expect(view.getByTestId("bonus-bid")).toBeTruthy();
  expect(view.queryByLabelText(/^Pay /)).toBeNull();
});

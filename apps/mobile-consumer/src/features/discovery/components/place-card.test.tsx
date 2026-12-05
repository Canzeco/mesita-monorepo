import { render } from "@testing-library/react-native";

import type { CatalogPlace } from "../model";
import { cardOffers } from "../model";
import { PlaceCard } from "./place-card";
import { SearchCard } from "./search-card";

const PLACE: CatalogPlace = {
  id: "a", slug: null, name: "Pinto", category: "Bar", photo: null, priceLevel: 2, rating: 4.4, reviews: 2150,
  hours: null, timezone: null, zone: "Centro", distanceKm: 0.31, isPremier: true, isAd: false, lat: null, lng: null,
};
const nothing = () => undefined;
const offers = { sell: ["voucher_welcome", "voucher_1000"], cashback_pct: 5 };

test("the Home Buy Credits percent skips Welcome once it's used, and there is no Pay box", () => {
  expect(cardOffers({ ...PLACE, offers })).toEqual([{ key: "prepay", words: "Buy Credits +50%", word: "Buy Credits", pct: 50 }]);
  expect(cardOffers({ ...PLACE, offers: { sell: ["voucher_1000", "voucher_200"], cashback_pct: 5 } })[0]?.words).toBe("Buy Credits +15%");
  expect(cardOffers({ ...PLACE, offers: { sell: [], cashback_pct: 5 } })).toEqual([]);
});

test("the Home card: Reserve | Buy Credits on one row, words only (MESITA-5348)", async () => {
  const both = await render(<PlaceCard place={{ ...PLACE, reservable: true, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(both.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(both.getByLabelText("Buy Credits +50% at Pinto")).toBeTruthy();
  expect(both.getByTestId("offer-row")).toBeTruthy();
  expect(both.queryByText(/\+?50%|Pay \d+%|Cashback/)).toBeNull();

  const prepayOnly = await render(<PlaceCard place={{ ...PLACE, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(prepayOnly.getByLabelText("Buy Credits +50% at Pinto")).toBeTruthy();
  expect(prepayOnly.queryByLabelText("Reserve at Pinto")).toBeNull();

  const none = await render(<PlaceCard place={PLACE} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(none.queryByText(/Buy Credits/)).toBeNull();
  expect(none.queryByTestId("offer-row")).toBeNull();
});

test("the Search map card is the Home card: Premier on the photo, Reserve | Buy Credits on one row (MESITA-5171)", async () => {
  const view = await render(
    <SearchCard place={{ ...PLACE, reservable: true, offers }} width={360} selected={false} saved={false} onOpen={nothing} onReserve={nothing} onSave={nothing} onShare={nothing} />,
  );
  expect(view.getByText("Premier")).toBeTruthy();
  expect(view.getByTestId("map-offer-row")).toBeTruthy();
  expect(view.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(view.getByLabelText("Buy Credits +50% at Pinto")).toBeTruthy();
  expect(view.queryByTestId("reserve-row")).toBeNull();
  expect(view.queryByLabelText(/^Pay /)).toBeNull();
});

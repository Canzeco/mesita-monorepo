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

test("the Home Prepay percent skips Welcome once it's used, and there is no Pay box", () => {
  expect(cardOffers({ ...PLACE, offers })).toEqual([{ key: "prepay", words: "Prepay +50%", word: "Prepay", pct: 50 }]);
  expect(cardOffers({ ...PLACE, offers: { sell: ["voucher_1000", "voucher_200"], cashback_pct: 5 } })[0]?.words).toBe("Prepay +15%");
  expect(cardOffers({ ...PLACE, offers: { sell: [], cashback_pct: 5 } })).toEqual([]);
});

test("the Home card puts Reserve and Prepay in one row; either alone takes it; neither, no row", async () => {
  const both = await render(<PlaceCard place={{ ...PLACE, reservable: true, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(both.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(both.getByLabelText("Prepay +50% at Pinto")).toBeTruthy();
  expect(both.getByTestId("reserve-prepay-row")).toBeTruthy();
  expect(both.queryByText(/Pay \d+%|Cashback/)).toBeNull();

  const reserve = await render(<PlaceCard place={{ ...PLACE, reservable: true }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(reserve.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(reserve.queryByText(/Prepay/)).toBeNull();

  const none = await render(<PlaceCard place={PLACE} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(none.queryByTestId("reserve-prepay-row")).toBeNull();
});

test("the Search band shows only Premier, Reserve and Prepay", async () => {
  const view = await render(
    <SearchCard place={{ ...PLACE, reservable: true, offers }} width={360} selected={false} saved={false} onOpen={nothing} onReserve={nothing} onSave={nothing} onShare={nothing} />,
  );
  expect(view.getByLabelText("Premier")).toBeTruthy();
  expect(view.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(view.getByLabelText("Prepay +50% at Pinto")).toBeTruthy();
  expect(view.queryByLabelText(/^Pay /)).toBeNull();
});

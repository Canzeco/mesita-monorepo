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
const offers = { sell: ["voucher_welcome", "voucher_1000"], voucher_pct: { voucher_welcome: 50, voucher_1000: 15 } };

test("the Home Buy Credits percent never leads with Welcome (gone, MESITA-6212), and there is no Pay box", () => {
  expect(cardOffers({ ...PLACE, offers })).toEqual([{ key: "prepay", words: "Buy Credits +15%", word: "Buy Credits", pct: 15 }]);
  expect(cardOffers({ ...PLACE, offers: { sell: ["voucher_1000", "voucher_200"], voucher_pct: { voucher_1000: 15, voucher_200: 10 } } })[0]?.words).toBe("Buy Credits +15%");
  expect(cardOffers({ ...PLACE, offers: { sell: [] } })).toEqual([]);
});

test("the Home card offers Reserve and Buy Credits, words only (MESITA-5348)", async () => {
  const both = await render(<PlaceCard place={{ ...PLACE, reservable: true, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(both.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(both.getByLabelText("Buy Credits +15% at Pinto")).toBeTruthy();
  expect(both.queryByText(/\+?15%|Pay \d+%|Cashback/)).toBeNull();

  const prepayOnly = await render(<PlaceCard place={{ ...PLACE, offers }} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(prepayOnly.getByLabelText("Buy Credits +15% at Pinto")).toBeTruthy();
  expect(prepayOnly.queryByLabelText("Reserve at Pinto")).toBeNull();

  const none = await render(<PlaceCard place={PLACE} saved={false} onOpen={nothing} onSave={nothing} onShare={nothing} />);
  expect(none.queryByText(/Buy Credits/)).toBeNull();
  expect(none.queryByLabelText("Reserve at Pinto")).toBeNull();
});

test("the Search map card offers what the Home card does, with Premier (MESITA-5171)", async () => {
  const view = await render(
    <SearchCard place={{ ...PLACE, reservable: true, offers }} width={360} selected={false} saved={false} onOpen={nothing} onReserve={nothing} onSave={nothing} onShare={nothing} />,
  );
  expect(view.getByText("Promoted")).toBeTruthy();
  expect(view.getByLabelText("Reserve at Pinto")).toBeTruthy();
  expect(view.getByLabelText("Buy Credits +15% at Pinto")).toBeTruthy();
  expect(view.queryByLabelText(/^Pay /)).toBeNull();
});

import { rankSchema, savedSchema } from "./api";
import { questionKey, questionOf } from "./families";
import { PAGE, pageIds, readActiveLocation, uniquePlaces, type CatalogPlace } from "./model";
import { savedToggleOf, withSaved } from "./queries";

const PLACE: CatalogPlace = {
  id: "a", slug: null, name: "Pinto", category: "Bar", photo: "p1", priceLevel: 2,
  hours: null, timezone: null, distanceKm: 0.31, isPremier: false, isAd: false, lat: null, lng: null,
};

test("a place keeps only what it can read", () => {
  const rank = rankSchema.parse({
    order: ["a", "b"],
    adIds: "gone",
    newer: true,
    places: [
      { id: "a", name: "Pinto", photos: ["http://old", "https://p1"], ad: true, price_level: "2", boost_tier: 2, offers: {} },
      { id: "b", photos: null, name: 5, price_level: {} },
    ],
  });
  expect(rank.adIds).toEqual([]);
  expect(rank.places[0]).toMatchObject({ name: "Pinto", photo: "https://p1", priceLevel: 2, isPremier: true, isAd: true });
  expect(rank.places[1]).toMatchObject({ name: "", photo: null, priceLevel: null, isPremier: false, isAd: false });
  expect(rankSchema.safeParse({ order: ["a"], places: [{ name: "no id" }] }).success).toBe(false);
});

test("Home asks the lens times the family, never rankMode family (MESITA-5176)", () => {
  expect(questionOf("nearby", "all")).toEqual({ rankMode: "nearby", familyKeys: [] });
  expect(questionOf("popular", "drinks")).toEqual({ rankMode: "popular", familyKeys: ["drinks"] });
  expect(questionKey(questionOf("nearby", "tacos"))).not.toBe(questionKey(questionOf("popular", "tacos")));
  expect(questionKey(questionOf("nearby", "tacos"))).not.toBe(questionKey(questionOf("nearby", "all")));
});

test("saving shows at once and unsaving takes it back", () => {
  const one = withSaved(undefined, PLACE, true);
  expect(one.ids).toEqual(["a"]);
  expect(withSaved(one, PLACE, true).ids).toEqual(["a"]);
  expect(withSaved(one, PLACE, false)).toEqual({ ids: [], places: [], truncated: false });
});

test("a like writes the saved row off, and a bare place on", () => {
  expect(savedToggleOf({ ids: ["a"], places: [PLACE] }, "a")).toEqual({ place: PLACE, on: false });
  const bare = { ...PLACE, id: "b", name: "", category: null, photo: null, priceLevel: null, distanceKm: null };
  expect(savedToggleOf({ ids: ["a"], places: [PLACE] }, "b")).toEqual({ place: bare, on: true });
  // The saved read has not answered.
  expect(savedToggleOf(undefined, "b")).toEqual({ place: bare, on: true });
});

test("pages walk the whole order once", () => {
  const order = Array.from({ length: 20 + PAGE + 5 }, (_, i) => String(i));
  expect([...order.slice(0, 20), ...pageIds(order, [], 20, 1), ...pageIds(order, [], 20, 2)]).toEqual(order);
  expect(pageIds(order, [], 20, 3)).toEqual([]);
  // Batch rounds (MESITA-5429): every page is the next round.
  expect(pageIds(order, [12, 12, 21], 12, 1)).toEqual(order.slice(12, 24));
  expect(pageIds(order, [12, 12, 21], 12, 2)).toEqual(order.slice(24));
  expect(pageIds(order, [12, 12, 21], 12, 3)).toEqual([]);
  const p = PLACE;
  expect(uniquePlaces([[p], [p, { ...p, id: "b" }]]).map((x) => x.id)).toEqual(["a", "b"]);
});

test("a saved location that cannot be read is none", () => {
  expect(readActiveLocation('{"lat":1,"lng":2,"name":"Roma"}')).toEqual({ lat: 1, lng: 2, name: "Roma" });
  for (const bad of [null, "", "{", '{"lat":"1","lng":2}', "null"]) expect(readActiveLocation(bad)).toBeNull();
});

test("the saved list keeps the server's truncated flag, and only true counts", () => {
  const read = (truncated: unknown) => savedSchema.parse({ ids: ["a"], places: [], truncated }).truncated;
  expect(read(true)).toBe(true);
  expect(read(false)).toBe(false);
  expect(read("yes")).toBe(false);
  expect(savedSchema.parse({ ids: ["a"], places: [] }).truncated).toBe(false);
  const cut = withSaved({ ids: ["a"], places: [PLACE], truncated: true }, { ...PLACE, id: "b" }, true);
  expect(cut.truncated).toBe(true);
});

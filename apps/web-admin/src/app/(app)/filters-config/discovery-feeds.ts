// Discovery's feeds (MESITA-7432, Pato 2026-12-18: "Build the table"): one
// feed = one list a guest sees = one row of numbers (`params.feeds`,
// discovery-feed-params.ts). Nothing is shared between rows.
//
//   proximity  Home, ranked from a point
//   map        the Search map: the places inside the screen's circle
//   city       Home for a picked city: the places inside the city's circle
//   credits    Buy Credits and Gift Credits
//   pay        Pay Bill
//
// No imports on purpose: the admin keeps a plain copy
// (apps/web-admin/src/app/(app)/filters-config/discovery-feeds.ts) and
// `discovery-surface.contract.test.ts` pins FEED_KEYS and FEEDS equal.

export const FEED_KEYS = ["proximity", "map", "city", "credits", "pay"] as const;
export type FeedKey = (typeof FEED_KEYS)[number];

export type Feed = {
  /** The admin's row name. */
  name: string;
  /** The line under it: where a guest sees this list. */
  where: string;
};

export const FEEDS: Record<FeedKey, Feed> = {
  proximity: { name: "Proximity", where: "Home, from the guest's location" },
  map: { name: "Map", where: "Search map" },
  city: { name: "City", where: "Home, with a city picked" },
  credits: { name: "Credits", where: "Buy and Gift Credits" },
  pay: { name: "Pay", where: "Pay Bill" },
};

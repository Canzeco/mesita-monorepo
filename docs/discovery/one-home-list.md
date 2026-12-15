# One Home list

Why Home shows one list of places, which lanes rank it, and the numbers to restore when it is split again. The lanes themselves are [Lanes and feeds](lanes-and-feeds.md); the phone's bar is [Mobile app › Home, Search and the place cards](../mobile-app/home-search-cards.md).

Pato, 2026-12-14 (MESITA-6958): with few places, Nearby and Popular showed nearly the same cards, so Home is Places · Social for a point as it already was for a city.

## The two switches

They move together:

- `HOME_SPLIT` in `_shared/discovery/discovery-feeds.ts` (and its admin twin). False: every Home rank weaves the feed **Home Places**, and reads Nearby's Temperature. `LIVE_FEED_KEYS` lists the feeds in use and `isIdleLane` the rows nothing reads; the admin shows only the rest.
- `SPLIT_POINT_BAR` in `apps/mobile/shared/src/features/discovery/families.ts`. False: the phone's bar for a point is Places · Social.

The four idle rows are never edited, renamed or dropped: the Lanes table hides them, and every Lanes save sends them back as stored. Setting both switches to true brings Nearby · Popular · Social back with the numbers under [The split-bar values](#the-split-bar-values) still live.

## Places starting values

Pato, 2026-12-14; reasoned from the formula, not measured on live places.

| Lane | Batch | Half distance | Distance exp | Timing | Google | Stars | Foursquare | Premier |
|---|---|---|---|---|---|---|---|---|
| Places Organic | 10 | 3 km | 2 | 2 | 0.33 | 2 | 20 | 0 (locked) |
| Places Inorganic | 10 | 3 km | 2 | 2 | 0.2 | 2 | 10 | 2 |

At 3 km and exponent 2 a place keeps 90% of its score at 1 km, 50% at 3 km, 20% at 6 km and 8% at 10 km: a place about five times better still wins from 6 km. Exponent 2 has no cliff, so a guest far from every place gets them in quality order. Timing 2 makes a typical open place worth about 3.4 times a closed one (4 is 12 times, 0.5 is 1.4 times). To tune: Half distance first (2 if far places lead too often, 5 if the list is too local); a walking city wants about 1.5 km and a spread-out one about 5, but the number is one for every city.

## The split-bar values

The numbers live in Admin on 2026-12-14, when the bar was Nearby · Popular · Social. They took long to find; keep them.

| Lane (stored key) | Batch | Half km | Distance exp | Timing | Google | Stars | Foursquare | Premier | Payments |
|---|---|---|---|---|---|---|---|---|---|
| Nearby Organic (`nearby`) | 5 | 0.5 | 5 | 4 | 0.33 | 2 | 20 | 0 | 0 |
| Nearby Inorganic (`nearbyPremier`) | 5 | 0.5 | 5 | 4 | 0.2 | 2 | 10 | 2 | 0 |
| Popular Organic (`popular`) | 10 | 10 | 3 | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Popular Inorganic (`popularPremier`) | 10 | 10 | 3 | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Map and City Organic (`map`) | 50 | none | none | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Map and City Inorganic (`mapPremier`) | 50 | none | none | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Buy Credits Inorganic (`credits`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |
| Pay Bill Inorganic (`pay`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |

# One Home list

Why Home shows one list of places, and the old numbers to start from if it is ever split again. The list's numbers are the Proximity row of [the feed table](lanes-and-feeds.md); the phone's bar is [Mobile app › Home, Search and the place cards](../mobile-app/home-search-cards.md).

Pato, 2026-12-14 (MESITA-6958): with few places, Nearby and Popular showed nearly the same cards, so Home is one list, Places, for a point as it already was for a city. Places stood beside Social until Social was removed (MESITA-8234); one segment draws no bar. On 2026-12-18 (MESITA-7432) the hidden Nearby and Popular rows left the server.

## Splitting it again

- `SPLIT_POINT_BAR` in `apps/mobile/shared/src/features/discovery/families.ts` brings the phone's Nearby · Popular bar back; today it is false and the phone always asks `nearby`.
- The server reads the Proximity row for `nearby` and `popular` alike. A split needs a row for each in `FEED_KEYS` and `DEFAULT_FEEDS`, and the rank to choose it.

## The split-bar values

The numbers live in Admin on 2026-12-14, when the bar was Nearby · Popular · Social. They took long to find; keep them. Organic was the regular places; Inorganic ranked the ad slots.

| Lane (stored key) | Batch | Half km | Distance exp | Timing | Google | Stars | Foursquare | Premier | Commerce |
|---|---|---|---|---|---|---|---|---|---|
| Nearby Organic (`nearby`) | 5 | 0.5 | 5 | 4 | 0.33 | 2 | 20 | 0 | 0 |
| Nearby Inorganic (`nearbyPremier`) | 5 | 0.5 | 5 | 4 | 0.2 | 2 | 10 | 2 | 0 |
| Popular Organic (`popular`) | 10 | 10 | 3 | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Popular Inorganic (`popularPremier`) | 10 | 10 | 3 | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Map and City Organic (`map`) | 50 | none | none | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Map and City Inorganic (`mapPremier`) | 50 | none | none | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Buy Credits Inorganic (`credits`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |
| Pay Bill Inorganic (`pay`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |

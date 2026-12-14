# Map

**The Map is the Search tab's map: it shows the best Mesita places inside the ring the guest sees.** It is Discovery's **Map pipeline**. The rule that shapes it: **distance is a screen, never a sort.** The visible map decides a circle around its centre; every ready Mesita place inside that circle is a candidate, and they are ranked by quality (Google, Stars, Foursquare, Timing) and, in the ad slots, by plan. Zooming in shrinks the ring and reloads; zooming out widens it with no ceiling. The best places come back as **pins** with cards; the next ones as **dots**, small marks with no card that invite a zoom.

One Edge Function serves it, `consumer-places-list`, to the phone's Search tab and to mesita.ai's Search page. It ranks in one SQL call, `map_rank_lanes`, over the Map's two lanes, Map and City Organic and Map and City Inorganic (they rank a picked city too, MESITA-6912), woven like Home's ([Discovery › Lanes and feeds](../discovery/lanes-and-feeds.md)). It never calls Google and writes nothing. The search bar that floats over the map is [Search](../search/README.md).

The folder also holds `consumer-geocode-reverse`, which names the point a guest stands on, and **saved addresses**, a signed-in guest's Home, Work, Hotel and Other on the phone (MESITA-6914).

## Topics

- [The Map](the-map.md)
- [On screen and reloads](on-screen.md)
- [Saved addresses and naming a point](saved-locations.md)

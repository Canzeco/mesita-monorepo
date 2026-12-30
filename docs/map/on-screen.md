# On screen and reloads

What the guest sees on the Search map, and when it asks the server again. The map is a screen of the ring the server searched: a dashed ring marks it, the best places are pins with a card rail, the next ones are dots, and the map reloads only when the guest moves it enough. The phone's code is `apps/mobile/shared/src/features/discovery/search-map.ts` (geometry and reload rules) and `screens/search-screen.tsx`; mesita.ai mirrors it in `apps/web-landing/src/components/guest/search/`. The full look of the screen and its cards is [Mobile app › Home, Search and the place cards](../mobile-app/home-search-cards.md).

## The ring

A screen-fixed dashed ring sits centred on the cross, its diameter 0.9 of the smaller side of the clear map (`RING_INSET`), so it always shows the area the next load searches. The load sends the clear part of the map, between the header and the card rail, as its bounds, so the server's circle is the ring drawn. The ring pulses while a load is in flight; the map is never shaded.

## Pins and dots

- **Pins** are the top places ("Most pins shown"), each with a card in the rail. Swiping the rail selects the pin.
- **Dots** are the ranked places after the pins, up to "Most marks shown" in all: no label, no tap, never in the rail. They tell the guest more places sit there; zooming in reloads a smaller ring, and its top places become pins.
- A dot that is also the place the guest just picked in the bar is dropped: that place is card one and a pin.
- **Colours**, three at most (Pato, MESITA-7136), all ringed white: **red** (`mapOffer`) for a place that is Premier or sells credits, **black** (`mapPin`) for every other place, **blue** (`mapYou`) for the guest's own position. Red marks stack above black ones. The selected pin keeps its colour and grows. A dot carries no offers, so only Premier reddens it.
- **The card's Reserve and Discounts are black** on the phone's map. Home's cards and the place page keep red and green. mesita.ai's card has a black Reserve and a green Prepay, and its pins are photos ([Discover](../guest-web/discover.md)).
- Place names show on pins from zoom 14 (`PIN_NAME_MIN_ZOOM`).

## The header

On the phone one search bar floats on the map, a little see-through: a search icon, the text field, and **Locate** as a round button inside the bar's right end (`components/search-header.tsx`). Beside it a black **Memo** button, hidden today, opens the chat ([Chat agent](../chat-agent/README.md)); it goes while the bar is open. Under it, a **Menu** chip stays pinned and the family chips slide beside it; a chip picks one family, sent as `familyKeys`. While the guest types, the results box covers the chip row ([Search](../search/README.md)).

mesita.ai's Discover has one row of filters, All, Premier, Partners and the families, over a phone's map and in the panel on a computer, and no Locate ([Discover](../guest-web/discover.md)).

## When the map reloads

The map reloads when it comes to rest, under two operator settings the server sends with every answer (`reloadIdleSec`, `reloadMinViewportPct`, set in Admin › Discovery › Map):

- **Rest time**: at most one reload per that many seconds, counted from the last reload.
- **Minimum move**: only when the camera has moved at least that share of the last-reload screen. The share is the larger of a pan, as a fraction of that view, and a zoom that scales it. Tiny pans add up against the last successful load.

The app clamps both values the same way the server does and falls back to built-in defaults when the server sends none (`reloadIdleSec`, `reloadMinViewportPct` in `search-map.ts`).

Only the guest's own moves reload. The camera moves by itself only on an explicit ask: the first location fix, Locate, or a pick in the bar. A load that leaves before its camera move lands sends the view the camera will show; a Location picked in the bar sends the area it fits.

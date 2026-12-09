// Shared Google Maps defaults for consumer surfaces (discover map + search map).
// Monterrey is the launch city; geolocation re-centers when available.

export const MONTERREY_CENTER = { lat: 25.6714, lng: -100.3094 } as const;

export const MAP_DEFAULT_ZOOM = 13;
export const MAP_USER_ZOOM = 14;

// A QUIET MAP (Pato, MESITA-2469: "think the apple or instagram
// aesthetic"; MESITA-2748: parks must actually read green, like OpenTable /
// Apple Maps, not grey paper). Apple Maps' trick: the tiles step back so
// the pins carry the colour. Google's business pins/labels stay hidden so
// Mesita's pins own the canvas. Inline styles work without a mapId.
//
// CLEARER, FEWER WORDS (Pato, MESITA-3992: "the colors of the map must be
// clearer"; "less words in the map … keep them but mention less"): land is
// near-white (it was warm paper), water a clean light blue, parks a clear
// mint, roads white edged in a light grey line so they still read on white
// land. Local street names are off; highway and arterial names show (Pato,
// MESITA-4017: "mention a bit more the names of the streets … just a bit
// more, minimum"; MESITA-3992 had them on highways only), and the city and
// area names stay, in a lighter grey.
export const MAP_MINIMAL_STYLES = [
  {
    featureType: "landscape",
    elementType: "geometry",
    stylers: [{ color: "#f8f8f7" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#b9dcf5" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#5d87a8" }],
  },
  {
    featureType: "poi",
    elementType: "geometry",
    stylers: [{ color: "#f1f1ef" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#cdeec4" }],
  },
  {
    featureType: "landscape.natural.landcover",
    elementType: "geometry",
    stylers: [{ color: "#e2f2da" }],
  },
  {
    featureType: "road",
    elementType: "geometry.fill",
    stylers: [{ color: "#ffffff" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#e4e4e2" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.fill",
    stylers: [{ color: "#fdfdfc" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#d9d9d6" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#9a9a9a" }],
  },
  {
    featureType: "administrative",
    elementType: "labels.text.fill",
    stylers: [{ color: "#7a7a7a" }],
  },
  // Hide Google's business pins + all POI text — colour, not label clutter.
  {
    featureType: "poi",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  {
    featureType: "road",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "road.local",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "administrative.land_parcel",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "administrative.neighborhood",
    stylers: [{ visibility: "off" }],
  },
] as const;

// One circle for every map pin: place (black/amber/purple) and you-are-here
// (blue). r=7 (Pato, MESITA-2757: "make the dots a bit smaller"; was 10)
// — the 44px pad keeps it tappable, and a cluster still shows the map.
// Every pin wears the same thin white ring (MESITA-3992, MESITA-3998); the
// selected pin is purple at the same r 7 (MESITA-4014).
// The visible circle sits in a 44px pad so the hit box is a finger, not
// the painted disk. Cursor stays default — never the pointing hand.
export const MAP_PLACE_PIN_RADIUS = 7;
// Premier (amber) is this same radius (MESITA-5001, Pato: "red dot must be
// same size as black dot or purple dot or blue dot"). It was r 9.
// The selected (purple) pin is the plain pin's size, like the blue dot
// (Pato, MESITA-4014: "purple and blue and black same size"; MESITA-3998
// drew it at r 10): it reads by colour alone.
export const MAP_PIN_HIT_SIZE = 44;
export const MAP_PIN_CURSOR = "default";
export const MAP_PIN_STROKE_WEIGHT = 1.25;
// ONE RING (Pato, MESITA-3998: "keep the same white borders in blue and
// purple dots … those little aesthetic asymmetries look ugly"): the
// selected pin's white ring is the you-are-here dot's, not a thicker one
// (3 until then); the selected pin reads by colour and size.
export const MAP_SELECTED_PIN_STROKE_WEIGHT = MAP_PIN_STROKE_WEIGHT;

/** SVG for the Search pin: near-invisible full pad + the coloured disk.
 *  Boost's ⚡ badge is gone (MESITA-2925): Premier is the amber disk alone. */
export function mapPinSvg(
  fillColor: string,
  strokeColor: string,
  strokeWeight: number = MAP_PIN_STROKE_WEIGHT,
  radius: number = MAP_PLACE_PIN_RADIUS,
): string {
  const size = MAP_PIN_HIT_SIZE;
  const mid = size / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${mid}" cy="${mid}" r="${mid - 0.5}" fill="#000000" fill-opacity="0.01"/>` +
    `<circle cx="${mid}" cy="${mid}" r="${radius}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="${strokeWeight}"/>` +
    `</svg>`
  );
}

/** A Map dot (MESITA-3980): a place past the pins, drawn small — "there is
 *  something here, zoom in". Not a hit target, so the pad is the disk. */
// A black dot is r 3: MESITA-3994 set 3.5 (between the first 2.5 and
// MESITA-3992's 4.5), and MESITA-4231 took half a pixel more off (Pato: "just
// a bit smaller"). An amber Premier dot is this same r 3 (MESITA-5001); it was 4.5.
export const MAP_DOT_RADIUS = 3;
export const MAP_DOT_SIZE = 12;

export function mapDotIcon(
  fillColor: string,
  strokeColor: string,
  radius: number = MAP_DOT_RADIUS,
) {
  const size = MAP_DOT_SIZE;
  const mid = size / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${mid}" cy="${mid}" r="${radius}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1"/>` +
    `</svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: { width: size, height: size },
    anchor: { x: mid, y: mid },
  };
}

export function mapPinIcon(
  fillColor: string,
  strokeColor: string,
  strokeWeight: number = MAP_PIN_STROKE_WEIGHT,
  radius: number = MAP_PLACE_PIN_RADIUS,
) {
  const size = MAP_PIN_HIT_SIZE;
  const mid = size / 2;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(mapPinSvg(fillColor, strokeColor, strokeWeight, radius))}`,
    scaledSize: { width: size, height: size },
    anchor: { x: mid, y: mid },
  };
}

// Search pins — same hexes as the results-row dots. THE LAW (Pato,
// 2026-10-12, MESITA-2158; 2026-10-18, MESITA-2316):
//
//   amber   Mesita Premier Places  — a paid tier, `boost_tier` 1..3
//   black   everything else         — a Mesita place that is not Premier
//                                     and a Google row alike
//
// The paint IS the set law, not a second opinion about it:
//
//   Google Places ⊃ Mesita Places ⊃ Mesita Premier Places
//
// Amber is Premier (Pato, MESITA-2925: "Kill Select and Boosted. Just
// Premier"). It was the operator's Selected mark (MESITA-2707), an Enrich
// run before that; enrichment paints nothing on the map. The brand-ink
// middle tone is gone (MESITA-2316).
//
// Blue is the guest's current location and is never a place pin.
//
// BLACK, AMBER, PURPLE, BLUE (Pato, MESITA-3992: "the non-premier places must
// be black dots. the selected place must be purple. the premier are the red
// dots. location is blue"): every place that is not Premier is black (it
// was a neutral grey, MESITA-2469), pins and dots alike.
// PREMIER YELLOW (Pato, 2026-11-28, MESITA-5154: "premier places in the map
// must be yellow, not red"; its red selected pin is purple again, below):
// Premier is yellow. A STRONG yellow since MESITA-5156 (Pato:
// "premier must have a stronger yellow in the map"): the pill's soft gold
// #E9C46A read as beige on the map's light tiles.
// AMBER, NOT YELLOW (Pato, 2026-11-30, MESITA-5261: "the yellow of premier must
// be more visible here. make the yellow kinda orange"): #FFC700 washed out on
// the light map.
export const MAP_PREMIER_PIN_COLOR = "#FF9F00";
export const MAP_PLACE_PIN_COLOR = "#111111";
// iOS systemBlue: the one blue on the screen, and it means "you"
// (MESITA-2469; was Tailwind #2563eb).
export const MAP_USER_LOCATION_PIN_COLOR = "#007aff";

// Every place pin rings WHITE, so a black disk reads on the map (it rang
// dark on grey, MESITA-2482). A SELECTED pin changes colour (Pato,
// MESITA-2488): PURPLE fill, same size, the same white ring, so it reads
// against both the gold and the black. Purple again since 2026-11-29 (Pato:
// "the selected place must be purple to avoid confusions, with
// reservations's red color"); red under MESITA-5154 read as the Reserve button. The
// blue you-are-here dot keeps a white ring (iOS).
export const MAP_SELECTED_PIN_COLOR = "#7c3aed";
export const MAP_SELECTED_PIN_STROKE_COLOR = "#ffffff";
export const MAP_PIN_STROKE_COLOR = "#ffffff";
export const MAP_USER_LOCATION_STROKE_COLOR = "#ffffff";

/** THE MAP'S GREEN, before its tiles land (Pato, 2026-11-23, MESITA-4803:
 *  "show it green the placeholder … grey seems bad"): the styled map's own
 *  park green. The canvas's color, and MAP_WAIT_CLASS for the boxes. */
export const MAP_WAIT_COLOR = "#cdeec4";
export const MAP_WAIT_CLASS = "bg-[#cdeec4]";

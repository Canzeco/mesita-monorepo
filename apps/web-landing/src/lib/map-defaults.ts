import { DS_COLOR } from "@/generated/design-system";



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
    stylers: [{ color: DS_COLOR["map-land"] }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: DS_COLOR["map-water"] }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: DS_COLOR["map-water-label"] }],
  },
  {
    featureType: "poi",
    elementType: "geometry",
    stylers: [{ color: DS_COLOR["map-poi"] }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: DS_COLOR["map-park"] }],
  },
  {
    featureType: "landscape.natural.landcover",
    elementType: "geometry",
    stylers: [{ color: DS_COLOR["map-cover"] }],
  },
  {
    featureType: "road",
    elementType: "geometry.fill",
    stylers: [{ color: DS_COLOR["map-road"] }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: DS_COLOR["map-road-edge"] }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.fill",
    stylers: [{ color: DS_COLOR["map-road"] }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: DS_COLOR["map-highway-edge"] }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: DS_COLOR["map-label"] }],
  },
  {
    featureType: "administrative",
    elementType: "labels.text.fill",
    stylers: [{ color: DS_COLOR["map-area-label"] }],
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

// THE PINS (MESITA-8156). The visible circle sits in a 44px pad so the hit
// box is a finger, not the painted disk. Cursor stays default, never the
// pointing hand.
export const MAP_PIN_HIT_SIZE = 44;
export const MAP_PIN_CURSOR = "default";

export type MapPinLook = {
  fill: string;
  stroke: string;
  strokeWeight: number;
  radius: number;
  /** The icon's box: the hit pad, or larger for a photo's ring. */
  size: number;
};

const MAP_INK = DS_COLOR.ink;
const MAP_WHITE = DS_COLOR.paper;
/** A Normal place: 14px, ink. */
export const MAP_NORMAL_PIN: MapPinLook = { fill: MAP_INK, stroke: MAP_WHITE, strokeWeight: 2, radius: 6, size: MAP_PIN_HIT_SIZE };
/** A Mesita Partner: 22px, voucher green. */
export const MAP_PARTNER_PIN: MapPinLook = { fill: DS_COLOR["buy-credits"], stroke: MAP_WHITE, strokeWeight: 3, radius: 9.5, size: MAP_PIN_HIT_SIZE };
/** A Premier place: a 48px white disc in a gold ring, its photo laid on it
 *  (SearchMapFaces). */
export const MAP_PREMIER_PIN: MapPinLook = { fill: MAP_WHITE, stroke: DS_COLOR["premier-gold"], strokeWeight: 3, radius: 22.5, size: 60 };
/** You. The system's `map-you`: the one blue on the screen. */
export const MAP_YOU_PIN: MapPinLook = { fill: DS_COLOR["map-you"], stroke: MAP_WHITE, strokeWeight: 1.25, radius: 7, size: MAP_PIN_HIT_SIZE };
/** How much the tapped pin grows; it keeps its colour (MESITA-7136). */
export const MAP_HELD_GROWTH = 3;

/** SVG for a pin: a near-invisible full pad and the disk. */
function mapPinSvg({ fill, stroke, strokeWeight, radius, size }: MapPinLook): string {
  const mid = size / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${mid}" cy="${mid}" r="${mid - 0.5}" fill="${MAP_INK}" fill-opacity="0.01"/>` +
    `<circle cx="${mid}" cy="${mid}" r="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWeight}"/>` +
    `</svg>`
  );
}

/** A Map dot (MESITA-3980): a place past the pins, drawn small — "there is
 *  something here, zoom in". Not a hit target, so the pad is the disk. */
// r 3, whatever the place is (MESITA-4231, MESITA-5001).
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

export function mapPinIcon(look: MapPinLook) {
  const { size } = look;
  const mid = size / 2;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(mapPinSvg(look))}`,
    scaledSize: { width: size, height: size },
    anchor: { x: mid, y: mid },
  };
}

/** THE MAP'S GREEN, before its tiles land (Pato, 2026-11-23, MESITA-4803:
 *  "show it green the placeholder … grey seems bad"): the styled map's own
 *  park green. The canvas's color, and MAP_WAIT_CLASS for the boxes. */
export const MAP_WAIT_COLOR = DS_COLOR["map-park"];
export const MAP_WAIT_CLASS = "bg-ds-map-park";

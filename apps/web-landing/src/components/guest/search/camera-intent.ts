// Imported from the old guest web's camera-intent.ts (f89818baa^; MESITA-6438).
//
// THE SEARCH MAP NEVER TELEPORTS (MESITA-2440, Pato 2026-10-19: "Don't
// teleport in the map. Check Google instead.").
//
// The camera moves only when the guest asked it to, the way Google Maps
// behaves:
//   • first load — the first GPS fix centres the map once, unless the guest
//     already moved it or picked something;
//   • the location disc — centre on the guest;
//   • a pin or rail-card TAP — pan only when the place is off-screen;
//   • a pin's SECOND tap — fly there: an animated pan to the sight, zoom
//     untouched (MESITA-2488);
//   • a search-bar pick — centre on the place, or fit a Location's viewport.
// It never moves on a later GPS fix, a rail SCROLL (that only rings the pin)
// or a catalog reload, and it never changes the zoom the guest chose; the
// one exception is the first-load fix, which zooms IN to street level when
// the map still shows the default city.
//
// A move the guest made reloads the area when the map comes to rest, at
// most once every `reloadIdleSec`, counted from the LAST RELOAD, not the
// last move (Pato, MESITA-2451), and only if the camera has moved at least
// `reloadMinViewportPct` of that last-reload screen (Pato, MESITA-2732).

import { haversineKm } from "@/lib/utils";
import type { ViewportBox } from "./SearchMap";
import { centerForSight, clearBox, viewportSight } from "./search-utils";
import { getSightFrame } from "./sight-frame";

type LatLng = { lat: number; lng: number };

/** What the page asks of the camera. `gen` makes every ask fire, even a
 *  repeat of the same coordinates (re-centre after wandering off). */
export type CameraIntent =
  | { gen: number; kind: "reveal"; lat: number; lng: number }
  | {
      gen: number;
      kind: "center";
      lat: number;
      lng: number;
      /** Zoom in to this level if the map is further out. First load only. */
      minZoom?: number;
      /** Go to exactly this level, in or out (the cities shortcut,
       *  MESITA-6518). Wins over minZoom. */
      zoom?: number;
    }
  | {
      gen: number;
      kind: "fit";
      bounds: { south: number; west: number; north: number; east: number };
    };

type CameraStep =
  | { kind: "none" }
  | { kind: "pan"; lat: number; lng: number; zoom: number | null }
  | {
      kind: "fit";
      bounds: { south: number; west: number; north: number; east: number };
    };

/** What a selection came from. Only a scroll leaves the camera alone. */
export type SelectionSource = "pin" | "card" | "scroll";

export function selectionMovesCamera(source: SelectionSource): boolean {
  return source !== "scroll";
}

/**
 * Does a GPS fix move the camera? Only the one the guest asked for (the
 * location disc with no fix yet), or the very first fix when nothing else
 * has claimed the camera. Every later fix only moves the blue dot.
 */
export function gpsFixMovesCamera(fix: {
  asked: boolean;
  firstFix: boolean;
  userMoved: boolean;
  picked: boolean;
}): boolean {
  if (fix.asked) return true;
  return fix.firstFix && !fix.userMoved && !fix.picked;
}

/** A camera as the map reports it at idle: its centre and zoom. */
export type CameraState = { lat: number; lng: number; zoom: number };

/**
 * Is this idle's camera the last idle's (MESITA-2510)? Then nothing moved
 * it — the map was resized (the band under it changed height) or a move
 * was a no-op — and the idle is not the guest's move: it must never reload.
 * Google keeps the centre and zoom through a resize; any drag, pinch or
 * wheel changes one of them.
 */
export function sameCamera(
  a: CameraState | null,
  b: CameraState | null,
): boolean {
  if (!a || !b) return false;
  return (
    a.zoom === b.zoom &&
    Math.abs(a.lat - b.lat) < 1e-9 &&
    Math.abs(a.lng - b.lng) < 1e-9
  );
}

/**
 * The share of the map the page's own chrome covers, so a place under it
 * counts as off-screen. Fractions of the viewport's height or width,
 * measured from each edge. Nothing floats over the map's foot since
 * MESITA-2509 (the cards, the count and the readout are in the band under
 * it), so the bottom keeps the same margin as the top (0.38 under the
 * floating cards, 0.12 under the floating pills).
 */
const VIEW_INSETS = {
  top: 0.06,
  bottom: 0.06,
  left: 0.08,
  right: 0.08,
} as const;

type Insets = { top: number; bottom: number; left: number; right: number };

/** Is the target inside the part of the viewport the guest can see? */
function isTargetVisible(
  view: ViewportBox,
  target: LatLng,
  insets: Insets = VIEW_INSETS,
): boolean {
  const height = view.north - view.south;
  if (!(height > 0)) return false;
  const north = view.north - height * insets.top;
  const south = view.south + height * insets.bottom;
  if (target.lat > north || target.lat < south) return false;
  // west > east is the dateline wrap: unwrap east by a full turn.
  const east = view.west <= view.east ? view.east : view.east + 360;
  const width = east - view.west;
  if (!(width > 0)) return false;
  let lng = target.lng;
  if (lng < view.west) lng += 360;
  return (
    lng >= view.west + width * insets.left && lng <= east - width * insets.right
  );
}

/** How close to the sight, as a share of the view, counts as "already
 *  there" for a pin's second tap (MESITA-2488). */
const UNDER_SIGHT_SHARE = 0.04;

/** Is the target already under the sight? Then a fly would not move. */
export function isUnderSight(
  view: ViewportBox | null,
  target: LatLng,
): boolean {
  if (!view) return false;
  const height = view.north - view.south;
  const east = view.west <= view.east ? view.east : view.east + 360;
  const width = east - view.west;
  if (!(height > 0) || !(width > 0)) return false;
  const sight = viewportSight(view);
  let dLng = Math.abs(target.lng - sight.lng);
  if (dLng > 180) dLng = 360 - dLng;
  return (
    Math.abs(target.lat - sight.lat) <= height * UNDER_SIGHT_SHARE &&
    dLng <= width * UNDER_SIGHT_SHARE
  );
}

/** The part of the map the floating header and rail cover, from the
 *  measured clear window (getSightFrame): a place under either counts as
 *  off-screen. Never less than VIEW_INSETS. */
function revealInsets(): Insets {
  const frame = getSightFrame();
  return {
    ...VIEW_INSETS,
    top: Math.max(VIEW_INSETS.top, frame.top),
    bottom: Math.max(VIEW_INSETS.bottom, 1 - frame.bottom),
    left: Math.max(VIEW_INSETS.left, frame.left),
    right: Math.max(VIEW_INSETS.right, 1 - frame.right),
  };
}

/** Does fitting these bounds leave the camera where it is? The clear window
 *  already holds them, centred on them, and they fill at least two fifths of
 *  it on the tighter axis (a fit lands on a whole zoom inside a margin, so
 *  never exactly). A fit that
 *  moves nothing fires no idle, and the programmatic flag it set would
 *  strand and swallow the guest's next move. */
function fitMovesNothing(
  view: ViewportBox,
  b: { south: number; west: number; north: number; east: number },
): boolean {
  const height = view.north - view.south;
  const east = view.west <= view.east ? view.east : view.east + 360;
  const width = east - view.west;
  if (!(height > 0) || !(width > 0)) return false;
  const bEast = b.west <= b.east ? b.east : b.east + 360;
  const bHeight = b.north - b.south;
  const bWidth = bEast - b.west;
  if (b.south < view.south || b.north > view.north) return false;
  if (b.west < view.west || bEast > east) return false;
  if (Math.max(bHeight / height, bWidth / width) < 0.4) return false;
  const dLat = Math.abs(
    (b.north + b.south) / 2 - (view.north + view.south) / 2,
  );
  const dLng = Math.abs((b.west + bEast) / 2 - (view.west + east) / 2);
  return dLat <= height * 0.01 && dLng <= width * 0.01;
}

/** About a metre: a centre this close is already where it was asked. */
const SAME_SPOT_KM = 0.001;

/** Turn an intent into the camera call it owes, given where the map is. */
export function cameraStep(
  intent: CameraIntent,
  view: ViewportBox | null,
  zoom: number | null,
): CameraStep {
  if (intent.kind === "fit") {
    if (view && fitMovesNothing(clearBox(view), intent.bounds))
      return { kind: "none" };
    return { kind: "fit", bounds: intent.bounds };
  }
  const target = { lat: intent.lat, lng: intent.lng };
  // The target lands under the sight (sightY, MESITA-2448), not the
  // canvas centre, so it sits above the rail. With no view yet there is no
  // span to offset by: the centre itself.
  const under = (scale: number) =>
    view ? centerForSight(view, target, scale) : target;
  if (intent.kind === "reveal") {
    if (view && isTargetVisible(view, target, revealInsets())) {
      return { kind: "none" };
    }
    return { kind: "pan", ...under(1), zoom: null };
  }
  const nextZoom =
    intent.zoom != null && intent.zoom !== zoom
      ? intent.zoom
      : intent.minZoom != null && (zoom == null || zoom < intent.minZoom)
        ? intent.minZoom
        : null;
  if (view && nextZoom == null) {
    const { lat, lng } = viewportSight(view);
    if (haversineKm(lat, lng, target.lat, target.lng) < SAME_SPOT_KM) {
      return { kind: "none" };
    }
  }
  const scale = nextZoom != null && zoom != null ? 2 ** (zoom - nextZoom) : 1;
  return { kind: "pan", ...under(scale), zoom: nextZoom };
}

/** How long the map must be still after a guest move before it reloads. */
export const RELOAD_IDLE_SEC_DEFAULT = 1.5;
const RELOAD_IDLE_SEC_MIN = 0.5;
const RELOAD_IDLE_SEC_MAX = 10;

export function clampReloadIdleSec(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return RELOAD_IDLE_SEC_DEFAULT;
  }
  return Math.min(RELOAD_IDLE_SEC_MAX, Math.max(RELOAD_IDLE_SEC_MIN, raw));
}

/**
 * How long a guest move waits before it reloads (Pato, MESITA-2451: "if
 * more than n seconds have happened since last reload"). Counted from the
 * last reload: none yet, or `minGapMs` already gone, reloads at once;
 * otherwise it waits out the rest of the gap.
 */
export function reloadWaitMs(
  lastLoadAt: number | null,
  now: number,
  minGapMs: number,
): number {
  if (lastLoadAt == null) return 0;
  return Math.max(0, lastLoadAt + minGapMs - now);
}

/** Min share of the last-reload screen a guest move must cover. */
export const RELOAD_MIN_VIEWPORT_PCT_DEFAULT = 15;
const RELOAD_MIN_VIEWPORT_PCT_MIN = 0;
const RELOAD_MIN_VIEWPORT_PCT_MAX = 50;

export function clampReloadMinViewportPct(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return RELOAD_MIN_VIEWPORT_PCT_DEFAULT;
  }
  return Math.min(
    RELOAD_MIN_VIEWPORT_PCT_MAX,
    Math.max(RELOAD_MIN_VIEWPORT_PCT_MIN, Math.round(raw * 10) / 10),
  );
}

function viewWidthDeg(box: ViewportBox): number {
  const east = box.west <= box.east ? box.east : box.east + 360;
  return east - box.west;
}

/**
 * How much of `from` (the last reload's screen) the camera has left: the
 * larger of a pan as a share of that view and a zoom that scales it.
 */
function cameraMovedShare(from: ViewportBox, to: ViewportBox): number {
  const fromH = from.north - from.south;
  const fromW = viewWidthDeg(from);
  if (!(fromH > 0) || !(fromW > 0)) return 1;
  const a = viewportSight(from);
  const b = viewportSight(to);
  let dLng = Math.abs(b.lng - a.lng);
  if (dLng > 180) dLng = 360 - dLng;
  const pan = Math.max(Math.abs(b.lat - a.lat) / fromH, dLng / fromW);
  const toH = to.north - to.south;
  const toW = viewWidthDeg(to);
  const scale = Math.max(
    Math.abs(toH / fromH - 1),
    toW > 0 ? Math.abs(toW / fromW - 1) : 0,
  );
  return Math.max(pan, scale);
}

/**
 * Has the camera left enough of the last-reload screen to refetch?
 * `minPct` 0 is MESITA-2451 (any guest move). No last-reload view yet
 * also fires — the first load already happened on first idle.
 */
export function reloadMoveMeetsMin(
  from: ViewportBox | null,
  to: ViewportBox,
  minPct: number,
): boolean {
  if (minPct <= 0) return true;
  if (!from) return true;
  return cameraMovedShare(from, to) * 100 >= minPct;
}

"use client";

// The Search page's map (imported from the old guest web's SearchMap.tsx,
// f89818baa^; MESITA-6438): the light-styled canvas, place pins, the user dot,
// the zoom buttons and the selected place's card. The page's panel, search
// field and chips sit on top of it. Taps report up (onTapPlacePin, onTapMap):
// a pin's first selects it and shows its card, its second opens the place.

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { APIProvider } from "@vis.gl/react-google-maps";
import type { Place } from "@/lib/api/places";
import type { Coords } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";
import type { MapDot } from "./catalog-api";
import type { CameraIntent } from "./camera-intent";
import type { ViewportBox, ViewportMeta } from "./search-map-camera";
import { SearchMapCanvas } from "./SearchMapCanvas";
import { SearchMapReticle } from "./SearchMapReticle";
import { MapFailureReporter, MapLoadingVeil } from "./search-map-status";

// The map's parts live beside it (MESITA-7057): the canvas, the pin icons,
// the viewport and camera, the ring, the loading veil. The page still reads
// the viewport types and the finger flag from here.
export {
  mapFingerIsDown,
  type ViewportBox,
  type ViewportMeta,
} from "./search-map-camera";

export function SearchMap({
  apiKey,
  places,
  dots = [],
  userLocation,
  chosenLocation,
  selectedId,
  searching,
  cameraIntent,
  card,
  onTapPlacePin,
  onTapMap,
  onFirstViewport,
  onMapFailed,
  onUserViewport,
  onCameraMoveStart,
}: {
  apiKey: string;
  /** Where the map opens with no device fix. */
  chosenLocation: Coords | null;
  places: Place[];
  /** Places n+1…m of this view (MESITA-3980): small, no label, no tap. */
  dots?: MapDot[];
  userLocation: Coords | null;
  selectedId: string | null;
  /** A catalog load is in flight: the search ring pulses. */
  searching: boolean;
  /**
   * The ONLY way the page moves the camera (MESITA-2440): an explicit ask
   * — first load, the location disc, a tap, a bar pick. `selectedId` only
   * rings a pin; it never pans, so a rail scroll or the card-0 fallback
   * cannot drag the map around.
   */
  cameraIntent?: CameraIntent | null;
  /** The selected place's card, or null: drawn by its pin. */
  card: ReactNode;
  /** A catalog pin was tapped; the page counts the taps. */
  onTapPlacePin: (place: Place) => void;
  /** The map itself was tapped. */
  onTapMap: () => void;
  onFirstViewport?: (box: ViewportBox) => void;
  /** The Maps script failed: no viewport will ever report. */
  onMapFailed?: () => void;
  onUserViewport?: (box: ViewportBox, meta: ViewportMeta) => void;
  /** The camera started moving: a pending reload is cancelled. */
  onCameraMoveStart?: () => void;
}) {
  const t = useT();
  // The Maps SDK bootstrap + first tile paint leave the canvas blank for a
  // beat — hold a green skeleton veil over it until tiles actually land
  // (or the SDK load fails, so the veil can't sit there forever).
  const [mapReady, setMapReady] = useState(false);
  const handleMapReady = useCallback(() => setMapReady(true), []);
  // Beside Google's own element, never inside it, so a press on the card or a
  // zoom button is not a press on the map.
  const [over, setOver] = useState<HTMLDivElement | null>(null);

  // No key, no map, so no viewport will ever report: tell the page, which
  // loads the rail from the visitor's point (or Distrito Tec). The same report
  // the Maps script failing gives (MapFailureReporter).
  const noKey = !apiKey;
  useEffect(() => {
    if (noKey) console.error("SearchMap: the Google Maps API key is missing");
  }, [noKey]);
  useEffect(() => {
    if (noKey) onMapFailed?.();
  }, [noKey, onMapFailed]);

  // No key → the overlays (search, Ask AI, rail) still work; the base
  // layer degrades to the map's own green instead of a dead screen. The line
  // sits in the middle of it (MESITA-6456): at the foot, a phone's card
  // rail covered it.
  if (!apiKey) {
    return (
      <div className="bg-ds-map-park absolute inset-0">
        <div className="text-muted-foreground bg-card/90 shadow-ds-card text-ds-caption-1 absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full px-3 py-2 font-semibold whitespace-nowrap backdrop-blur">
          <MapPin className="h-3 w-3" />
          {t("guest.search.noMap")}
        </div>
      </div>
    );
  }

  return (
    // A size container, so the ring reads the map's width and height (cqw, cqh).
    // data-map-zoom: a pinch here zooms the map; anywhere else on a phone it
    // is cancelled (NoPageZoom, MESITA-6849).
    <div
      className="[container-type:size] absolute inset-0 overflow-hidden"
      data-map-zoom
    >
      {/* NO PLACES LIBRARY (MESITA-6438): nothing on the web calls
          google.maps.places any more; the bar filters the loaded places. */}
      <APIProvider apiKey={apiKey}>
        <SearchMapCanvas
          places={places}
          dots={dots}
          userLocation={userLocation}
          chosenLocation={chosenLocation}
          selectedId={selectedId}
          cameraIntent={cameraIntent}
          over={over}
          card={card}
          onTapPlacePin={onTapPlacePin}
          onTapMap={onTapMap}
          onReady={handleMapReady}
          onFirstViewport={onFirstViewport}
          onUserViewport={onUserViewport}
          onCameraMoveStart={onCameraMoveStart}
        />
        {!mapReady && <MapLoadingVeil onGiveUp={handleMapReady} />}
        <MapFailureReporter onFailed={onMapFailed} />
      </APIProvider>
      {mapReady && <SearchMapReticle searching={searching} />}
      <div
        ref={setOver}
        className="pointer-events-none absolute inset-0 z-20"
      />
    </div>
  );
}

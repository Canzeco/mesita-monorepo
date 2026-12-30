"use client";

// THE MAP CANVAS (split from SearchMap.tsx, MESITA-7057): the Google map
// itself, its dots, the user dot, the place pins and their labels.

import { useMemo } from "react";
import { Map, Marker } from "@vis.gl/react-google-maps";
import type { Place } from "@/lib/api/places";
import { DISTRITO_TEC_POINT } from "@/lib/saved-locations";
import {
  MAP_DEFAULT_ZOOM,
  MAP_USER_ZOOM,
  MAP_WAIT_COLOR,
  MAP_MINIMAL_STYLES,
  MAP_PIN_CURSOR,
} from "@/lib/map-defaults";
import { cardPhoto } from "@/lib/place-placeholder";
import { useCapabilities } from "@/lib/use-capabilities";
import type { Coords } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";
import type { MapDot } from "./catalog-api";
import type { CameraIntent } from "./camera-intent";
import { SearchMapPinLabels } from "./SearchMapPinLabels";
import { SearchMapFaces } from "./SearchMapFaces";
import { placeKind } from "./search-pins";
import {
  dotIcon,
  labelClearance,
  pinZ,
  placeIcon,
  userIcon,
  Z,
} from "./search-map-icons";
import {
  CameraDirector,
  OpenUnderSight,
  ViewportReporter,
  type ViewportBox,
  type ViewportMeta,
} from "./search-map-camera";

// THE START POINT (MESITA-6438): Distrito Tec, the phone's and Home's default
// (lib/saved-locations.ts), replaces the old Monterrey centre.
const START = DISTRITO_TEC_POINT;

function hasCoords(
  place: Place,
): place is Place & { lat: number; lng: number } {
  return typeof place.lat === "number" && typeof place.lng === "number";
}

export function SearchMapCanvas({
  places,
  dots,
  userLocation,
  chosenLocation,
  selectedId,
  cameraIntent,
  onTapPlacePin,
  onReady,
  onFirstViewport,
  onUserViewport,
  onCameraMoveStart,
}: {
  places: Place[];
  dots: MapDot[];
  userLocation: Coords | null;
  chosenLocation: Coords | null;
  selectedId: string | null;
  cameraIntent?: CameraIntent | null;
  /** A catalog pin was tapped; the page counts the taps (select · fly ·
   *  open, MESITA-2488). */
  onTapPlacePin: (place: Place) => void;
  onReady: () => void;
  onFirstViewport?: (box: ViewportBox) => void;
  onUserViewport?: (box: ViewportBox, meta: ViewportMeta) => void;
  onCameraMoveStart?: () => void;
}) {
  const t = useT();
  const caps = useCapabilities();
  const located = useMemo(
    () =>
      places
        .filter(hasCoords)
        .map((place) => ({ place, kind: placeKind(place, caps) })),
    [places, caps],
  );
  // A chosen pin wins over the phone (MESITA-5008): Distrito Tec, or any
  // saved location, is where the map opens. Current location is no pin.
  const opensAt = chosenLocation ?? userLocation;

  // One array per places change, so the labels draw when the pins did,
  // not on every render of the map.
  const labelItems = useMemo(
    () =>
      located.map(({ place, kind }) => ({
        id: place.id,
        lat: place.lat,
        lng: place.lng,
        title: place.name,
        clearance: labelClearance(kind),
      })),
    [located],
  );
  const faces = useMemo(
    () =>
      located
        .filter(({ kind }) => kind.premier)
        .map(({ place, kind }) => ({
          id: place.id,
          lat: place.lat,
          lng: place.lng,
          photo: cardPhoto(place),
          partner: kind.partner,
          z: pinZ(kind, place.id === selectedId) + 1,
        })),
    [located, selectedId],
  );

  return (
    <Map
      // Uncontrolled: these are read once, at mount. Every later move is a
      // CameraIntent the guest asked for.
      defaultCenter={opensAt ?? START}
      defaultZoom={opensAt ? MAP_USER_ZOOM : MAP_DEFAULT_ZOOM}
      gestureHandling="greedy"
      disableDefaultUI
      // `disableDefaultUI` does NOT cover this one. Google keeps a "Keyboard
      // shortcuts" button in the bottom attribution strip, which on a phone is
      // an offer of a keyboard the guest cannot use, sitting in the few pixels
      // of map the result card has not already taken. The attribution and
      // Terms beside it are Google's licence terms and stay.
      keyboardShortcuts={false}
      clickableIcons={false}
      reuseMaps
      backgroundColor={MAP_WAIT_COLOR}
      draggableCursor={MAP_PIN_CURSOR}
      draggingCursor={MAP_PIN_CURSOR}
      className="absolute inset-0 h-full w-full cursor-default [&_*]:!cursor-default"
      colorScheme="LIGHT"
      styles={
        MAP_MINIMAL_STYLES as unknown as Parameters<typeof Map>[0]["styles"]
      }
      onTilesLoaded={onReady}
    >
      {/* THE DOTS (Pato, MESITA-3980: "little dots means that there is
          something but i need to make zoom to load them"): under every pin
          (THE STACK), never a tap, never a label. Zooming in reloads the map and the top ones become pins. */}
      {dots.map((dot) => (
        <Marker
          key={`dot:${dot.id}`}
          position={{ lat: dot.lat, lng: dot.lng }}
          icon={dotIcon(dot.premier)}
          clickable={false}
          zIndex={dot.premier ? Z.premierDot : Z.dot}
          optimized={false}
          cursor={MAP_PIN_CURSOR}
        />
      ))}
      {userLocation && (
        <Marker
          position={userLocation}
          title={t("guest.search.youAreHere")}
          icon={userIcon()}
          clickable={false}
          zIndex={Z.you}
          optimized={false}
          cursor={MAP_PIN_CURSOR}
        />
      )}
      {located.map(({ place, kind }) => (
        <Marker
          key={place.id}
          position={{ lat: place.lat, lng: place.lng }}
          title={place.name}
          icon={placeIcon(kind, place.id === selectedId)}
          zIndex={pinZ(kind, place.id === selectedId)}
          optimized={false}
          cursor={MAP_PIN_CURSOR}
          // Select (ink pin + rail) · fly there · open — the page counts.
          onClick={() => onTapPlacePin(place)}
        />
      ))}
      <OpenUnderSight />
      {cameraIntent && <CameraDirector intent={cameraIntent} />}
      <SearchMapFaces faces={faces} />
      <SearchMapPinLabels focusedId={selectedId} items={labelItems} />
      <ViewportReporter
        onFirst={onFirstViewport}
        onUser={onUserViewport}
        onMoveStart={onCameraMoveStart}
      />
    </Map>
  );
}

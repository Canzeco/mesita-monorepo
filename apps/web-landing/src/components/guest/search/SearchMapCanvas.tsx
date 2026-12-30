"use client";

// THE MAP CANVAS (split from SearchMap.tsx, MESITA-7057): the Google map
// itself, its dots, the user dot, the place pins and their labels, and the
// two things drawn over it: the zoom buttons and the selected place's card.

import { type ReactNode, useMemo, useState } from "react";
import { createPortal } from "react-dom";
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
import { bonusPctWords } from "@mesita/place-profile/lib/offers";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { useCapabilities } from "@/lib/use-capabilities";
import type { Coords } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";
import type { MapDot } from "./catalog-api";
import type { CameraIntent } from "./camera-intent";
import { SearchMapPinLabels } from "./SearchMapPinLabels";
import { SearchMapCard } from "./SearchMapCard";
import { SearchMapFaces, type MapFace } from "./SearchMapFaces";
import { SearchMapZoom } from "./SearchMapZoom";
import { isLocated, placeKind } from "./search-pins";
import {
  dotIcon,
  labelClearance,
  pickPhotoPins,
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

const halfStep = (zoom: number) => Math.floor(zoom * 2) / 2;

export function SearchMapCanvas({
  places,
  dots,
  userLocation,
  chosenLocation,
  selectedId,
  cameraIntent,
  over,
  card,
  onTapPlacePin,
  onTapMap,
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
  /** The layer over the map that holds the zoom buttons and the card. */
  over: HTMLElement | null;
  /** The selected place's card (MapPlaceCard), drawn by its pin. */
  card: ReactNode;
  /** A catalog pin was tapped: select, then open. */
  onTapPlacePin: (place: Place) => void;
  /** The map itself was tapped, not a pin. */
  onTapMap: () => void;
  onReady: () => void;
  onFirstViewport?: (box: ViewportBox) => void;
  onUserViewport?: (box: ViewportBox, meta: ViewportMeta) => void;
  onCameraMoveStart?: () => void;
}) {
  const t = useT();
  const caps = useCapabilities();
  // A chosen pin wins over the phone (MESITA-5008): Distrito Tec, or any
  // saved location, is where the map opens. Current location is no pin.
  const opensAt = chosenLocation ?? userLocation;
  const opensZoom = opensAt ? MAP_USER_ZOOM : MAP_DEFAULT_ZOOM;
  // The zoom the photos are given room at (pickPhotoPins), in half steps, so
  // a pinch does not draw every pin again on each frame.
  const [zoom, setZoom] = useState(halfStep(opensZoom));
  const pins = useMemo(
    () =>
      places.filter(isLocated).map((place, rank) => ({
        place,
        kind: placeKind(place, caps),
        rank,
      })),
    [places, caps],
  );
  const located = useMemo(() => {
    const photos = pickPhotoPins(
      pins.map(({ place, kind }) => ({
        id: place.id,
        lat: place.lat,
        lng: place.lng,
        premier: kind.premier,
        hasPhoto: Boolean(cardPhoto(place)),
      })),
      zoom,
      selectedId,
    );
    return pins.map((pin) => ({ ...pin, photo: photos.has(pin.place.id) }));
  }, [pins, zoom, selectedId]);
  const selected = located.find(({ place }) => place.id === selectedId)?.place;

  // One array per places change, so the labels draw when the pins did,
  // not on every render of the map.
  const labelItems = useMemo(
    () =>
      located.map(({ place, kind, photo }) => ({
        id: place.id,
        lat: place.lat,
        lng: place.lng,
        title: place.name,
        clearance: labelClearance(kind, photo),
      })),
    [located],
  );
  const faces = useMemo(
    () =>
      located.flatMap(({ place, kind, photo, rank }): MapFace[] => {
        const disc = kind.premier || photo;
        if (!disc) return [];
        const held = place.id === selectedId;
        const mark = placePlaceholder(place);
        return [
          {
            id: place.id,
            lat: place.lat,
            lng: place.lng,
            photo: cardPhoto(place),
            mark: mark.kind === "emoji" ? mark.emoji : mark.text,
            premier: kind.premier,
            held,
            bonus: kind.partner ? bonusPctWords(kind.pct) : null,
            z: pinZ(kind, held, rank) + 1,
          },
        ];
      }),
    [located, selectedId],
  );

  return (
    <Map
      // Uncontrolled: these are read once, at mount. Every later move is a
      // CameraIntent the guest asked for.
      defaultCenter={opensAt ?? START}
      defaultZoom={opensZoom}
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
      // The opening city's fit may change the zoom before onZoomChanged is
      // listening, so the first tiles read it too.
      onTilesLoaded={(e) => {
        setZoom(halfStep(e.map.getZoom() ?? opensZoom));
        onReady();
      }}
      onClick={onTapMap}
      onZoomChanged={(e) => setZoom(halfStep(e.detail.zoom))}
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
      {located.map(({ place, kind, photo, rank }) => (
        <Marker
          key={place.id}
          position={{ lat: place.lat, lng: place.lng }}
          title={place.name}
          icon={placeIcon(kind, photo, place.id === selectedId)}
          zIndex={pinZ(kind, place.id === selectedId, rank)}
          optimized={false}
          cursor={MAP_PIN_CURSOR}
          // Select and show its card, then open: the page counts.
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
      {over
        ? createPortal(
            <>
              <SearchMapZoom />
              {selected && card ? (
                <SearchMapCard key={selected.id} at={selected}>
                  {card}
                </SearchMapCard>
              ) : null}
            </>,
            over,
          )
        : null}
    </Map>
  );
}

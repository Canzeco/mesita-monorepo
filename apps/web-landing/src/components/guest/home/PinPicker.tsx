"use client";

// THE PIN STEP FOR A VISITOR (MESITA-6436), cut from the old guest web's
// PinPicker (MESITA-2501, MESITA-2947). The map moves under a fixed pin and
// "Use this spot" makes it where Home looks from. A visitor has no saved
// list, so there is no name and nothing is stored on the server; the street
// line and the search on the map are gone too, because
// consumer-geocode-reverse and consumer-places-suggest are quiet for an
// anonymous caller (packages/place-profile/src/lib/anonymous-gate.ts).
//
//   ┌ ‹  Pick a spot ──────────────┐
//   │        [ map, greedy ]       │
//   │             📍 fixed     (◎) │
//   ├──────────────────────────────┤
//   │ [        Use this spot     ] │
//   └──────────────────────────────┘
//
// The map is the Maps JavaScript API on NEXT_PUBLIC_GMP_KEY, the old guest
// web's browser key. No key in the build: the map says it is unavailable
// and Back is the way out.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Loader2, MapPin, Navigation } from "lucide-react";
import { APIProvider, APILoadingStatus, Map, Marker, useApiLoadingStatus, useMap } from "@vis.gl/react-google-maps";
import { setActiveLocation } from "@/lib/active-location";
import {
  MAP_MINIMAL_STYLES,
  MAP_USER_LOCATION_PIN_COLOR,
  MAP_USER_LOCATION_STROKE_COLOR,
  MAP_WAIT_CLASS,
  MAP_WAIT_COLOR,
  mapPinIcon,
} from "@/lib/map-defaults";
import {
  useLocateUser,
  useOnUserFix,
  useUserLocation,
  useUserLocationError,
  useUserLocationLocating,
} from "@/lib/use-user-location";
import { PRIMARY_BUTTON_CLASS, SHEET_TITLE_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export type LatLng = { lat: number; lng: number };
/** The picker's first camera. */
export type PickerCamera = { center: LatLng; zoom: number };

/** A map that failed this many times reloads the page instead. */
const MAP_RETRIES = 1;

export function PinPicker({
  camera,
  onBack,
  onDone,
}: {
  camera: PickerCamera;
  onBack: () => void;
  /** The pin is Home's point: close the modal. */
  onDone: () => void;
}) {
  const t = useT();
  const apiKey = process.env.NEXT_PUBLIC_GMP_KEY ?? "";
  const [center, setCenter] = useState<LatLng | null>(null);
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!apiKey) console.error("[pin-picker] maps_key_missing", { env: "NEXT_PUBLIC_GMP_KEY" });
  }, [apiKey]);

  const save = () => {
    if (!center) return;
    setActiveLocation({ kind: "pin", lat: center.lat, lng: center.lng });
    onDone();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pin-picker>
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("home.pin.back")}
          className="hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full transition"
          data-pin-picker-back
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.25} aria-hidden />
        </button>
        <h2 ref={titleRef} tabIndex={-1} className={cn(SHEET_TITLE_CLASS, "min-w-0 truncate outline-none")}>
          {t("home.pin.title")}
        </h2>
      </div>

      {/* The map takes the room: a one-finger drag moves the map, never the
          page. */}
      <div
        role="application"
        aria-label={t("home.pin.mapLabel")}
        className="relative min-h-[45vh] flex-1 overflow-hidden"
        data-pin-picker-map
      >
        {apiKey ? (
          <APIProvider key={mapAttempt} apiKey={apiKey}>
            <PinMapLayer
              camera={camera}
              moving={moving}
              moved={moved}
              onMove={() => {
                setMoving(true);
                setMoved(true);
              }}
              onIdle={(c) => {
                setMoving(false);
                setCenter(c);
              }}
              attempt={mapAttempt}
              onRetry={() => setMapAttempt((n) => n + 1)}
            />
          </APIProvider>
        ) : (
          <MapUnavailable />
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-3 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {moved ? t("home.pin.adjust") : t("home.pin.place")}
        </p>
        <button
          type="button"
          onClick={save}
          disabled={!center || moving}
          className={PRIMARY_BUTTON_CLASS}
          data-pin-picker-save
        >
          {t("home.pin.use")}
        </button>
      </div>
    </div>
  );
}

/** The map, the fixed pin over its centre and "Use my location". */
function PinMapLayer({
  camera,
  moving,
  moved,
  onMove,
  onIdle,
  attempt,
  onRetry,
}: {
  camera: PickerCamera;
  moving: boolean;
  moved: boolean;
  onMove: () => void;
  onIdle: (center: LatLng) => void;
  attempt: number;
  onRetry: () => void;
}) {
  const t = useT();
  const status = useApiLoadingStatus();
  const failed = status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;
  const logged = useRef(false);

  useEffect(() => {
    if (!failed || logged.current) return;
    logged.current = true;
    console.error("[pin-picker] maps_load_failed", {
      reason: status,
      host: typeof window === "undefined" ? null : window.location.host,
      attempt,
    });
  }, [failed, status, attempt]);

  if (failed) return <MapUnavailable canRetry={attempt < MAP_RETRIES} onRetry={onRetry} />;

  return (
    <>
      <div aria-hidden className={cn("absolute inset-0", MAP_WAIT_CLASS)} />
      <Map
        backgroundColor={MAP_WAIT_COLOR}
        defaultCenter={camera.center}
        defaultZoom={camera.zoom}
        gestureHandling="greedy"
        disableDefaultUI
        keyboardShortcuts={false}
        clickableIcons={false}
        colorScheme="LIGHT"
        styles={MAP_MINIMAL_STYLES as unknown as Parameters<typeof Map>[0]["styles"]}
        className="absolute inset-0 h-full w-full"
      >
        <PinCamera onMove={onMove} onIdle={onIdle} />
        <UserDot />
      </Map>
      <CenterPin lifted={moving} />
      {!moved ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center" data-pin-picker-hint>
          <span className="bg-card/95 rounded-full px-3 py-1.5 text-xs font-semibold shadow-md">{t("home.pin.place")}</span>
        </div>
      ) : null}
      <UseMyLocation />
    </>
  );
}

/** Reports every move and every settle as the pin's new spot. */
function PinCamera({ onMove, onIdle }: { onMove: () => void; onIdle: (center: LatLng) => void }) {
  const map = useMap();
  const latest = useRef({ onMove, onIdle });
  useEffect(() => {
    latest.current = { onMove, onIdle };
  }, [onMove, onIdle]);

  useEffect(() => {
    if (!map) return;
    const start = map.addListener("dragstart", () => latest.current.onMove());
    const zoom = map.addListener("zoom_changed", () => latest.current.onMove());
    const idle = map.addListener("idle", () => {
      const c = map.getCenter();
      if (c) latest.current.onIdle({ lat: c.lat(), lng: c.lng() });
    });
    return () => {
      start.remove();
      zoom.remove();
      idle.remove();
    };
  }, [map]);

  return null;
}

/** The visitor's blue dot, when there is a fix. */
function UserDot() {
  const coords = useUserLocation();
  if (!coords) return null;
  const icon = mapPinIcon(MAP_USER_LOCATION_PIN_COLOR, MAP_USER_LOCATION_STROKE_COLOR);
  return <Marker position={coords} clickable={false} icon={icon.url} title="You're here" />;
}

/** "Use my location": pans to the fix; asks for one only if the browser has
 *  not refused. */
function UseMyLocation() {
  const t = useT();
  const map = useMap();
  const coords = useUserLocation();
  const locating = useUserLocationLocating();
  const error = useUserLocationError();
  const locate = useLocateUser();
  const [wanted, setWanted] = useState(false);
  const [off, setOff] = useState(false);

  useOnUserFix((fix) => {
    if (!wanted || !map) return;
    map.panTo(fix);
    setWanted(false);
  });

  const onClick = () => {
    setOff(false);
    if (coords && map) {
      map.panTo(coords);
      return;
    }
    if (error === "denied" || error === "unsupported") {
      setOff(true);
      return;
    }
    setWanted(true);
    locate();
  };

  const showOff = off || (wanted && !locating && error !== null);

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        aria-label={t("home.pin.useMyLocation")}
        className="bg-card absolute right-3 bottom-3 flex h-11 w-11 items-center justify-center rounded-full shadow-md"
        data-pin-picker-locate
      >
        {wanted && locating ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Navigation className="h-4 w-4" strokeWidth={2.25} aria-hidden />
        )}
      </button>
      {showOff ? (
        <p
          className="bg-card/95 text-muted-foreground absolute bottom-3 left-3 rounded-full px-3 py-1.5 text-xs"
          role="status"
          data-pin-picker-location-off
        >
          {t("home.pin.locationOff")}
        </p>
      ) : null}
    </>
  );
}

/** The fixed pin: its tip sits on the map's centre; it lifts while the map
 *  moves. */
function CenterPin({ lifted }: { lifted: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2" data-pin-picker-pin>
      <div
        className={cn(
          "bg-foreground/25 absolute top-0 left-0 h-1.5 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[1px] transition-transform duration-150",
          lifted ? "scale-125" : "scale-100",
        )}
      />
      <MapPin
        className={cn(
          "fill-foreground text-card absolute bottom-0 left-0 h-9 w-9 -translate-x-1/2 transition-transform duration-150 motion-reduce:transition-none",
          lifted ? "-translate-y-2 motion-reduce:translate-y-0" : "translate-y-0",
        )}
        strokeWidth={1.5}
      />
    </div>
  );
}

/** The map could not load: Retry (or Reload once the retries are spent);
 *  with no key, the message alone. */
function MapUnavailable({ canRetry = false, onRetry }: { canRetry?: boolean; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="bg-muted absolute inset-0 flex flex-col items-center justify-center gap-3" data-pin-picker-map-failed>
      <p className="text-muted-foreground text-sm">{t("home.pin.mapFailed")}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={() => (canRetry ? onRetry() : window.location.reload())}
          className="bg-card border-border h-11 rounded-full border px-5 text-sm font-semibold"
        >
          {canRetry ? t("home.pin.retry") : t("home.pin.reload")}
        </button>
      ) : null}
    </div>
  );
}

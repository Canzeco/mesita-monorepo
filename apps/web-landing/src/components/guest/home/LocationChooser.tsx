"use client";

// THE LOCATION CHOOSER FOR A VISITOR (MESITA-6436), cut from the old guest
// web's LocationChooser (MESITA-4542, MESITA-2945 "all in one box",
// MESITA-4739 "signed out, no dead ends"). A visitor is anonymous, so there
// is no search (consumer-places-suggest is quiet for them), no saved pins and
// no sign-in row. ONE CARD OF THREE ROWS:
//
//   ➤ Current location     the browser's fix; asks, and says why it failed
//   🔖 Distrito Tec         the built-in pin, where a visitor starts
//   📍 Pick on map          the pin step (PinPicker)
//
// Every row writes lib/active-location.ts, which Home reads.

import { useState, type ReactNode } from "react";
import { Bookmark, Check, Loader2, MapPin, Navigation } from "lucide-react";
import { setActiveLocation, useGuestChoice } from "@/lib/active-location";
import { MONTERREY_CENTER } from "@/lib/map-defaults";
import { distritoTecLocation } from "@/lib/saved-locations";
import {
  LOCATION_HELP,
  useLocateUser,
  useOnUserFix,
  useUserLocation,
  useUserLocationError,
  useUserLocationLocating,
} from "@/lib/use-user-location";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { PinPicker, type PickerCamera } from "./PinPicker";

const ICON = "h-4 w-4 shrink-0";

/** Inside the floating modal (MESITA-4628): the rows run to the card's
 *  edges, hairlines between them. */
const FLUSH_CARD_CLASS = "border-border bg-card divide-border divide-y -mx-5 -mt-5 border-b";

/** Where the pin step opens. */
const PIN_ZOOM = 16;

export type PickerTarget = { camera: PickerCamera };

export function LocationChooser({
  onDone,
  picker,
  onPickerChange,
  bodyClassName,
}: {
  /** A location was chosen: the modal closes. */
  onDone: () => void;
  /** The pin step, owned by the modal so its backdrop and Escape act as Back. */
  picker: PickerTarget | null;
  onPickerChange: (next: PickerTarget | null) => void;
  bodyClassName?: string;
}) {
  const t = useT();
  const choice = useGuestChoice();
  const coords = useUserLocation();
  const locating = useUserLocationLocating();
  const locate = useLocateUser();
  const locError = useUserLocationError();
  // The visitor tapped "Current location" with no fix: stay until the answer
  // lands (MESITA-2615); a fix is the choice.
  const [wantFix, setWantFix] = useState(false);
  const distrito = distritoTecLocation();

  useOnUserFix(() => {
    if (!wantFix) return;
    setWantFix(false);
    setActiveLocation({ kind: "here" });
    onDone();
  });

  if (picker) {
    return (
      <PinPicker
        key={`${picker.camera.center.lat},${picker.camera.center.lng}`}
        camera={picker.camera}
        onBack={() => onPickerChange(null)}
        onDone={onDone}
      />
    );
  }

  const locatingHere = coords === null && locating;
  const help = coords === null && !locating && locError ? LOCATION_HELP[locError] : null;

  const chooseHere = () => {
    if (coords !== null) {
      setActiveLocation({ kind: "here" });
      onDone();
      return;
    }
    // The current choice stays until the fix lands.
    setWantFix(true);
    locate();
  };

  const row = (r: {
    key: string;
    title: string;
    sub?: string | null;
    icon: ReactNode;
    selected?: boolean;
    onClick: () => void;
    alert?: string | null;
  }) => (
    <li key={r.key} className="flex items-center">
      <button
        type="button"
        onClick={r.onClick}
        aria-pressed={r.selected}
        className="hover:bg-muted/60 flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition"
      >
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition",
            r.selected ? "bg-foreground text-paper" : "bg-muted text-foreground",
          )}
          aria-hidden
        >
          {r.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{r.title}</span>
          {r.alert ? (
            <span className="text-destructive mt-0.5 block text-xs" role="status" data-places-location-help>
              {r.alert}
            </span>
          ) : r.sub ? (
            <span className="text-muted-foreground mt-0.5 block truncate text-xs">{r.sub}</span>
          ) : null}
        </span>
        {r.selected ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-label={t("home.location.chosen")} /> : null}
      </button>
    </li>
  );

  return (
    <div className={cn("flex flex-col gap-4", bodyClassName)} data-places-location-chooser>
      <ul role="list" aria-label={t("home.location.title")} className={FLUSH_CARD_CLASS} data-places-location>
        {row({
          key: "here",
          title: locatingHere ? t("home.location.locating") : t("home.location.current"),
          sub: t("home.location.shareHint"),
          icon: locatingHere ? (
            <Loader2 className={cn(ICON, "animate-spin")} />
          ) : (
            <Navigation className={ICON} strokeWidth={2.25} />
          ),
          selected: choice.kind === "here" && coords !== null,
          alert: help,
          onClick: chooseHere,
        })}
        {row({
          key: "distrito",
          title: distrito.name,
          sub: distrito.formattedAddress,
          icon: <Bookmark className={ICON} strokeWidth={2.25} />,
          selected: choice.kind === "distrito",
          onClick: () => {
            setWantFix(false);
            setActiveLocation({ kind: "distrito" });
            onDone();
          },
        })}
        {row({
          key: "pin",
          title: t("home.location.pickOnMap"),
          sub: choice.kind === "pin" ? t("home.location.pinned") : t("home.location.pickHint"),
          icon: <MapPin className={ICON} strokeWidth={2.25} />,
          selected: choice.kind === "pin",
          onClick: () => {
            setWantFix(false);
            const center =
              choice.kind === "pin" ? { lat: choice.lat, lng: choice.lng } : (coords ?? MONTERREY_CENTER);
            onPickerChange({ camera: { center, zoom: PIN_ZOOM } });
          },
        })}
      </ul>
    </div>
  );
}

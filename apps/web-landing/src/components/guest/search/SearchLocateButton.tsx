"use client";

import { LocateFixed } from "lucide-react";

import { cn } from "@/lib/utils";
import { LOCATION_HELP, type LocationError } from "@/lib/use-user-location";

import { BAR_LOCATE, HEADER_ICON, HEADER_ICON_STROKE } from "./header-classes";

// The map's location control (imported from the old guest web's
// SearchLocateButton.tsx, f89818baa^; MESITA-6438): the search bar's LEFT END,
// joined (Pato, MESITA-4814), ink on white. One tap, two meanings: with no fix
// yet it asks the browser for one (the permission prompt is the browser's);
// with a fix it recentres the camera on the visitor. A refusal turns the icon
// red and its name says why (LOCATION_HELP); the web has no toast, so the
// sentence lives on the button's title too.
export function SearchLocateButton({
  located,
  locating,
  error,
  onClick,
}: {
  located: boolean;
  locating: boolean;
  error: LocationError | null;
  onClick: () => void;
}) {
  const blocked = error !== null && !located && !locating;
  const label = locating
    ? "Locating"
    : located
      ? "Recentre on your location"
      : blocked && error
        ? LOCATION_HELP[error]
        : "Use my location";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={locating}
      data-active={located ? "true" : undefined}
      aria-busy={locating || undefined}
      aria-label={label}
      title={blocked ? label : undefined}
      className={cn(BAR_LOCATE, "disabled:hover:bg-card [&:disabled>svg]:opacity-60")}
    >
      <LocateFixed
        className={cn(HEADER_ICON, locating && "animate-pulse", blocked && "text-destructive")}
        strokeWidth={HEADER_ICON_STROKE}
        aria-hidden
      />
    </button>
  );
}

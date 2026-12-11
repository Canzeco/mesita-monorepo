"use client";

// HOME'S CITY BOX (MESITA-6564, Pato 2026-12-09: "for location, in both home
// and search, is just select cities"): a 40px dark pill (MESITA-6613), a pin, the city Home
// looks from and a chevron. A tap opens the same Cities list as Search's pill
// (CitiesPanel, lib/cities.ts) under it; a pick moves Home to the city's
// centre (lib/active-location.ts, kind "city") and closes the list. A
// visitor with no pick sees Monterrey (Home still looks from Distrito Tec,
// inside it). Current location and Pick on map are gone from Home; an older
// stored "here" or pin still works and the box names it as before.
// History: MESITA-2405, MESITA-2480, MESITA-4749, MESITA-6436.

import { useEffect, useRef, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { setActiveLocation, useActiveLocation } from "@/lib/active-location";
import { useUserLocation } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { CitiesPanel } from "../search/SearchCities";

/** The box: a dark 40px pill like the phone app's (MESITA-6613, Pato
 *  2026-12-10: "the location button must be dark"), #141414 fill, white
 *  words and icons; from lg 12px corners and 14px semibold words. */
export const HOME_LOCATION_CLASS =
  "border-transparent bg-[#141414] text-white hover:bg-[#2a2a2a] focus-visible:ring-ring ml-auto flex h-10 max-w-[65%] min-w-0 items-center gap-1.5 rounded-[18px] border px-3 text-base font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] lg:rounded-[12px] lg:text-sm";

/** THE TOP BAR'S LOOK (MESITA-6611, the canvas's "Monterrey ▾"): on the
 *  ink band from md, a 44px round pill with a #3a3a3a hairline, no fill,
 *  white 15px semibold words, pin and chevron. Merged over the box's own
 *  classes, so only these differ. */
const BAND_LOCATION_CLASS =
  "h-15 max-w-[240px] gap-2 rounded-full border-white/45 bg-transparent px-5 text-[17px] font-bold text-white hover:border-white hover:bg-transparent focus-visible:ring-white lg:rounded-full lg:border-white/45 lg:bg-transparent lg:text-[17px] lg:hover:border-white";

/** The city a visitor with no pick is in. */
const DEFAULT_CITY = "Monterrey";

/** `bar`: the wide top bar's pill (shell/TopBar, MESITA-6611); the list
 *  opens under it from its right edge. Home's phone header keeps the box. */
/** `band`: Home's wide plum header (MESITA-6665), a white-hairline pill as
 *  tall as the search field and the lenses beside it. */
export function LocationPicker({ band = false }: { band?: boolean }) {
  const t = useT();
  const active = useActiveLocation();
  const coords = useUserLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const label = active
    ? active.kind === "city"
      ? active.name
      : active.kind === "pin"
        ? t("home.location.pinned")
        : DEFAULT_CITY
    : coords
      ? t("home.location.current")
      : t("home.location.locating");
  const cityId = active?.kind === "city" ? active.key.slice("city:".length) : active?.kind === "distrito" ? "monterrey" : null;

  // A press outside or Escape closes the list.
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative ml-auto flex max-w-[65%] min-w-0 md:ml-0 md:max-w-none" data-home-location>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("home.location.change", { place: label })}
        className={cn(HOME_LOCATION_CLASS, "ml-0 max-w-full", band && BAND_LOCATION_CLASS)}
      >
        <MapPin className="h-[18px] w-[18px] shrink-0" strokeWidth={2.25} aria-hidden />
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-white transition-transform", open && "rotate-180")}
          strokeWidth={2.25}
          aria-hidden
        />
      </button>
      {open && (
        <CitiesPanel
          cityId={cityId}
          onPick={(c) => {
            setActiveLocation({ kind: "city", id: c.id });
            setOpen(false);
          }}
          className={cn(
            "absolute top-12 right-0 z-50 md:right-auto md:left-0 lg:right-0 lg:left-auto",
            band && "top-[68px]",
          )}
        />
      )}
    </div>
  );
}

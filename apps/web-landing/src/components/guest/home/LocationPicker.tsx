"use client";

// HOME'S LOCATION BOX (MESITA-2405, MESITA-2480, MESITA-4749), imported from
// the old guest web for Home on mesita.ai (MESITA-6436) and checked against
// the phone's home-header.tsx: a 40px grey box at the band's right, a pin,
// where Home looks from and a muted chevron. A tap opens the floating
// location modal. While a "Current location" ask is out it says
// "Locating…"; a visitor always has a point otherwise (Distrito Tec by
// default), so the old red "No location" state is gone.

import { useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { useActiveLocation } from "@/lib/active-location";
import { useUserLocation } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";
import { LocationModal } from "./LocationModal";
import type { PickerTarget } from "./LocationChooser";

export const HOME_LOCATION_CLASS =
  "border-transparent bg-muted text-foreground hover:bg-border focus-visible:ring-ring ml-auto flex h-10 max-w-[65%] min-w-0 items-center gap-1.5 rounded-[18px] border px-3 text-base font-semibold outline-none transition focus-visible:ring-2 active:scale-[0.98]";

export function LocationPicker() {
  const t = useT();
  const active = useActiveLocation();
  const coords = useUserLocation();
  const [open, setOpen] = useState(false);
  // The pin step, owned here so the backdrop and Escape act as Back.
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const label = active
    ? active.kind === "pin"
      ? t("home.location.pinned")
      : active.name
    : coords
      ? t("home.location.current")
      : t("home.location.locating");

  const close = () => {
    setOpen(false);
    setPicker(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t("home.location.change", { place: label })}
        className={HOME_LOCATION_CLASS}
        data-home-location
      >
        <MapPin className="h-[18px] w-[18px] shrink-0" strokeWidth={2.25} aria-hidden />
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown className="text-muted-foreground h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
      </button>
      <LocationModal open={open} onClose={close} picker={picker} onPickerChange={setPicker} />
    </>
  );
}

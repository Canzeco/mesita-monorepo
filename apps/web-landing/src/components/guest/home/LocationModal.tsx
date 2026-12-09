"use client";

import { X } from "lucide-react";
import { useT } from "@/i18n/useT";
import { LocalDialog } from "./LocalDialog";
import { LocationChooser, type PickerTarget } from "./LocationChooser";

// THE LOCATION MODAL FLOATS (Pato, 2026-11-21, MESITA-4628), imported from
// the old guest web for Home on mesita.ai (MESITA-6436): a header with
// "Location" and an X over the chooser's one card. The pin step grows the
// card to the full height so the map has room; there the backdrop and Escape
// act as Back.
export function LocationModal({
  open,
  onClose,
  picker,
  onPickerChange,
}: {
  open: boolean;
  onClose: () => void;
  picker: PickerTarget | null;
  onPickerChange: (next: PickerTarget | null) => void;
}) {
  const t = useT();
  const pinStep = picker !== null;
  return (
    <LocalDialog
      open={open}
      onClose={pinStep ? () => onPickerChange(null) : onClose}
      ariaLabel={t("home.location.title")}
      fit={!pinStep}
      scroll={pinStep}
    >
      {pinStep ? null : (
        <header className="border-border flex h-14 shrink-0 items-center border-b pr-1.5 pl-5">
          <h2 className="text-foreground flex-1 text-base font-semibold">{t("home.location.title")}</h2>
          <button
            type="button"
            aria-label={t("home.location.close")}
            onClick={onClose}
            className="text-foreground hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full transition"
          >
            <X className="h-6 w-6" strokeWidth={2.25} />
          </button>
        </header>
      )}
      <LocationChooser
        onDone={onClose}
        picker={picker}
        onPickerChange={onPickerChange}
        bodyClassName={pinStep ? "flex min-h-0 flex-1 flex-col" : "scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto p-5"}
      />
    </LocalDialog>
  );
}

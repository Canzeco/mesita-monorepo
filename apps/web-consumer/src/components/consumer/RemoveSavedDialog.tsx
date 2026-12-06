"use client";

import { useState } from "react";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { useT } from "@/i18n/useT";

// REMOVING FROM SAVED ASKS FIRST (Pato, 2026-11-22, MESITA-4676: "add
// verification modal to remove place from saved"). Home's cards, Search's
// map card and the place screen's Saved tile all ask here before a saved
// place leaves Saved; saving still happens at once. A plain two-button
// confirm, no font-loading card, so Home's and Search's modules stay light.
export function RemoveSavedDialog({
  name,
  onConfirm,
  onCancel,
}: {
  /** The place waiting for a yes; null when closed. */
  name: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  // The question and its line in the guest's language (MESITA-5819); the
  // buttons stay English.
  const t = useT();
  // THE NAME OUTLIVES THE CLOSE (MESITA-6058): the caller nulls `name` as
  // the dialog starts its fade, so the line keeps the last place it asked
  // about instead of flipping to the generic one while it fades.
  // Held as state, set while rendering (React's "adjust state on a prop
  // change"), so no ref is read during render.
  const [named, setNamed] = useState<string | null>(name);
  if (name !== null && name !== named) setNamed(name);
  return (
    <LocalDialog open={name !== null} onClose={onCancel} ariaLabel={t("me.saved.removeTitle")}>
      <div className="p-5" data-remove-saved>
        <p className="text-foreground text-lg font-semibold">{t("me.saved.removeTitle")}</p>
        <p className="text-muted-foreground mt-1 text-sm">
          {named ? t("me.saved.removeNamed", { name: named }) : t("me.saved.removePlace")}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="border-border bg-card text-foreground hover:bg-muted h-12 rounded-full border text-base font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="bg-foreground text-background h-12 rounded-full text-base font-semibold transition hover:opacity-90"
          >
            Remove
          </button>
        </div>
      </div>
    </LocalDialog>
  );
}

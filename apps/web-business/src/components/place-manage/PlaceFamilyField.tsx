"use client";

import { SettingsRow } from "./SettingsRows";
import { PlaceFamilyPicker } from "./PlaceFamilyPicker";
import { usePlaceContext } from "./PlaceContext";
import { useT } from "@/i18n/useT";

// Editable (MESITA-2893, Pato, 2026-10-27: "the places actually save
// their family"). A place's Mesita Families are 1–5 of the twenty-five, picked by
// the Description step's model on Create and every Enrich (MESITA-2891) and
// stored; the operator may set them here, saved with Basics through
// business-place-update. A hand-set list is operator-owned: Enrich keeps it
// until the row's Reset (MESITA-2829's mark, the same as name, presentation
// and tags). Clearing the list makes the place Undefined and owns nothing.

export function PlaceFamilyField({
  value,
  onChange,
  disabled,
  labelRight,
}: {
  value: string[];
  onChange: (families: string[]) => void;
  disabled?: boolean;
  /** Basics' Reset (MESITA-2829): "Enrich keeps it · Reset" while owned. */
  labelRight?: React.ReactNode;
}) {
  const t = useT();
  const max = usePlaceContext().profile.fieldLimits.familiesPerPlaceMax;
  return (
    <SettingsRow label={t("profile.label.mesitaFamilies")}>
      <PlaceFamilyPicker value={value} onChange={onChange} disabled={disabled} />
      <p className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 text-[0.8125rem] tabular-nums" aria-live="polite">
        {value.length}{" "}{t("profile.label.of")}{" "}{max}
        {labelRight}
      </p>
    </SettingsRow>
  );
}

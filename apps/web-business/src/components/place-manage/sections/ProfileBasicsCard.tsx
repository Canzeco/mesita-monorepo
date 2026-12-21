"use client";

// Profile › Basics (MESITA-7019 split it out of PlaceSection.tsx).

import { useState } from "react";
import { type AdminPlace, type PlaceFieldLimits, updatePlace } from "../actions";
import { PlaceFamilyField } from "../PlaceFamilyField";
import { PlaceGoogleCategoriesField, PlaceMesitaTagsField } from "../PlaceCategoryListFields";
import { INPUT_BASE } from "@/components/ui/manage";
import { FromNote, SettingsCard, SettingsRow } from "../SettingsRows";
import { usePlaceContext } from "../PlaceContext";
import { formatPlacePriceRange, MAX_PRICE_LEVEL, priceLevelName } from "../place-price";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import type { Form, OperatorField } from "./profile-form";

// Price is Google-Places inferred — read-only. Filled $ + dimmed remainder
// plus the numeric band already implied by price_level + currency.
function PriceDisplay({
  level,
  currency,
}: {
  level: number | null | undefined;
  currency: string | null | undefined;
}) {
  const name = priceLevelName(level);
  if (name == null || level == null) {
    return <span className="text-muted-foreground">—</span>;
  }
  const n = Math.min(MAX_PRICE_LEVEL, Math.round(level));
  const range = formatPlacePriceRange(level, currency);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="font-semibold tracking-wide">
        <span className="text-foreground">{"$".repeat(n)}</span>
        <span className="text-muted-foreground/40">
          {"$".repeat(MAX_PRICE_LEVEL - n)}
        </span>
      </span>
      <span className="text-muted-foreground">{name}</span>
      {range ? <span className="text-muted-foreground">{range}</span> : null}
    </span>
  );
}

export function ProfileBasicsCard({
  place,
  form,
  set,
  limits,
  anyPending,
}: {
  place: AdminPlace;
  form: Form;
  set: <K extends keyof Form>(k: K, val: Form[K]) => void;
  limits: PlaceFieldLimits;
  anyPending: boolean;
}) {
  const { savePending, setPlace } = usePlaceContext();
  const t = useT();
  // Basics' Reset (MESITA-2829): hand an operator-owned field back to Enrich.
  const [resetting, setResetting] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const owned = new Set(place.operator_fields ?? []);
  const resetField = async (field: OperatorField) => {
    setResetting(field);
    setResetError(null);
    const r = await attempt(updatePlace({ id: place.id, reset_fields: [field] }));
    setResetting(null);
    if (r.ok) setPlace((prev) => ({ ...prev, operator_fields: r.data.place.operator_fields ?? [] }));
    else setResetError(r.error);
  };
  const resetControl = (field: OperatorField) =>
    owned.has(field) ? (
      <span className="inline-flex items-center gap-2">
        <span className="text-muted-foreground text-ds-caption-2">{t("profile.label.enrichKeepsIt")}</span>
        <button
          type="button"
          className="text-primary text-ds-caption-2 font-medium underline-offset-4 hover:underline disabled:opacity-50"
          disabled={savePending || resetting !== null}
          onClick={() => void resetField(field)}
        >
          {resetting === field ? t("profile.label.resetting") : t("profile.label.reset")}
        </button>
      </span>
    ) : undefined;

  // The six Basics rows, in Pato's order (2026-10-27): Google name · price ·
  // category · Mesita families · presentation · tags. The name is Google's
  // and nobody edits it (MESITA-6669). Families, presentation and tags are the
  // operator's to edit; an edit sticks through Enrich until its Reset
  // (MESITA-2829, families since MESITA-2893).
  return (
    <SettingsCard title={t("profile.label.basics")} sub={t("profile.aboutSubtitle")}>
      <SettingsRow label={t("profile.label.googleName")} action={<FromNote />}>
        {(place.google_name ?? "").trim() || "—"}
      </SettingsRow>
      <SettingsRow label={t("profile.label.googlePrice")} action={<FromNote />}>
        <PriceDisplay level={place.price_level} currency={place.currency} />
      </SettingsRow>
      <PlaceGoogleCategoriesField />
      <PlaceFamilyField
        labelRight={resetControl("family_keys")}
        value={form.family_keys}
        onChange={(families) => set("family_keys", families.slice(0, limits.familiesPerPlaceMax))}
        disabled={anyPending}
      />
      <SettingsRow label={t("profile.label.mesitaPresentation")} className="sm:items-start">
        <textarea
          aria-label={t("profile.label.mesitaPresentation")}
          value={form.description}
          onChange={(e) => set("description", e.target.value.slice(0, limits.descriptionMax))}
          rows={5}
          maxLength={limits.descriptionMax}
          disabled={anyPending}
          className={INPUT_BASE + " px-4 py-3 leading-relaxed"}
        />
        <p className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 text-ds-footnote tabular-nums">
          {form.description.length} / {limits.descriptionMax}
          {resetControl("description")}
        </p>
      </SettingsRow>
      <PlaceMesitaTagsField
        labelRight={resetControl("tags")}
        value={form.tags}
        onChange={(tags) => set("tags", tags.slice(0, limits.tagsPerPlaceMax))}
        disabled={anyPending}
      />
      {resetError ? (
        <li role="alert" className="text-destructive px-4 py-3 text-ds-subhead sm:px-6">
          {resetError}
        </li>
      ) : null}
    </SettingsCard>
  );
}

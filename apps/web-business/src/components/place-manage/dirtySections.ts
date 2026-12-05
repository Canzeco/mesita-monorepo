import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";

/** Stable keys registered via PlaceContext.setSectionDirty. */
const DIRTY_SECTION_ORDER = ["place", "photos", "profile_photo", "products"] as const;

export type DirtySectionKey = (typeof DIRTY_SECTION_ORDER)[number];

// The KEYS are storage vocabulary — `products` is the column the box writes
// (places.products.menu). The LABELS are what a human reads, and the box is
// called Menus (Pato live 2026-08-22: "rename products to menus"); its body
// copy already said "No menus yet" / "New menu", so the title was the only
// word still out of step.
const DIRTY_SECTION_LABELS: Record<DirtySectionKey, string> = {
  place: "Place",
  photos: "Photos",
  profile_photo: "Profile picture",
  products: "Menus",
};

/** Human labels for currently-dirty sections, in UI order. */
export function dirtySectionLabels(
  dirtyMap: Record<string, boolean>,
): string[] {
  const labels: string[] = [];
  for (const key of DIRTY_SECTION_ORDER) {
    if (dirtyMap[key]) labels.push(DIRTY_SECTION_LABELS[key]);
  }
  // Unknown keys last, stable alpha — shouldn't happen in prod.
  for (const key of Object.keys(dirtyMap).sort()) {
    if ((DIRTY_SECTION_ORDER as readonly string[]).includes(key)) continue;
    if (dirtyMap[key]) labels.push(key);
  }
  return labels;
}

// The owner's words come from the catalogs (MESITA-5832): the caller's `t`,
// English by default. The section names stay English, as the editor shows them.
export function dirtyDialogTitle(labels: string[], t: TFunction = EN_T): string {
  if (labels.length === 1) return t("profile.unsavedTitleOne", { section: labels[0] });
  return t("profile.unsavedTitle");
}

export function dirtyDialogNavBody(labels: string[], t: TFunction = EN_T): string {
  if (labels.length === 0) return t("profile.unsavedBody");
  if (labels.length === 1) return t("profile.unsavedBodyOne", { section: labels[0] });
  return t("profile.unsavedBodyMany", { sections: labels.join(", ") });
}

export function dirtyDialogReenrichBody(labels: string[]): string {
  const where =
    labels.length === 0
      ? "fields you're editing"
      : labels.length === 1
        ? `your unsaved ${labels[0]} edits`
        : `your unsaved edits (${labels.join(", ")})`;
  return `Re-enrich can overwrite ${where}. Discard unsaved changes and queue the Enricher, or cancel and save first.`;
}

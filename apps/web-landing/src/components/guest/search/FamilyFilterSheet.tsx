"use client";

import { CategoriesModal } from "@/components/guest/home/CategoriesModal";
import { EVERY_CHIP } from "@/components/guest/home/CatalogRails";
import { FamilyMark } from "@/lib/family-icons";
import { FILTERABLE_PLACE_FAMILIES, type FamilyKey } from "@/lib/place-families";
import { cn } from "@/lib/utils";

/** The "every family" chip's word, as Home's strip says it (CatalogRails). */
export const EVERY_LABEL = "All";

// SEARCH'S MENU (imported from the old guest web's FamilyFilterSheet.tsx,
// f89818baa^; MESITA-6438; Pato, MESITA-4469: "modal in search must be
// similar as modal in home" and "not multiselector"). Home's Categories
// modal: the same floating card, the same circles, one pick. A tap chooses
// that one family, or All, and closes.

const TILE = "flex w-auto shrink-0 flex-col items-center gap-0.5 pb-1 type-meta transition active:scale-[0.96]";
const CIRCLE = "flex h-11 w-11 items-center justify-center rounded-full text-lg leading-none transition";
const CIRCLE_OFF = "bg-card border-border border";
const CIRCLE_ON = "bg-foreground border border-transparent";
const NAME = "relative w-full truncate text-center";

function Circle({ mark, label, on, onPick }: { mark: string; label: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={on} className={TILE}>
      <span aria-hidden className={cn(CIRCLE, on ? CIRCLE_ON : CIRCLE_OFF)}>
        <FamilyMark name={mark} />
      </span>
      <span className={cn(NAME, on ? "text-foreground font-semibold" : "text-muted-foreground font-semibold")}>
        {label}
      </span>
    </button>
  );
}

export function FamilyFilterSheet({
  open,
  onClose,
  applied,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  /** The family applied now, if one is. */
  applied: readonly FamilyKey[];
  onApply: (families: FamilyKey[]) => void;
}) {
  const selected = applied.length === 1 ? applied[0] : null;
  const pick = (families: FamilyKey[]) => {
    onApply(families);
    onClose();
  };

  return (
    <CategoriesModal
      open={open}
      onClose={onClose}
      // ALL, THEN THE FAMILIES (Pato, MESITA-5199).
      specials={<Circle mark={EVERY_CHIP} label={EVERY_LABEL} on={applied.length === 0} onPick={() => pick([])} />}
    >
      {FILTERABLE_PLACE_FAMILIES.map((family) => (
        <Circle
          key={family.key}
          mark={family.key}
          label={family.label}
          on={selected === family.key}
          onPick={() => pick([family.key])}
        />
      ))}
    </CategoriesModal>
  );
}

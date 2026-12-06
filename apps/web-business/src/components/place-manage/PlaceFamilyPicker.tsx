"use client";

import { useMemo, useRef, useState } from "react";
import { Check, Pencil, Plus, Search, X } from "lucide-react";
import { usePlaceContext } from "./PlaceContext";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "@/lib/ui-classes";
import { useModalKeys, useReturnFocus } from "@/lib/use-modal-keys";
import type { PlaceFamilyOption } from "./actions";
import { useT } from "@/i18n/useT";

// The twenty-five Mesita Families as a multi-select (MESITA-2893), the Tags picker's
// shape: chips for the picked ones, a modal with search to change them, the
// "n / max" counter, and no more picks once the cap is reached. The vocabulary
// arrives on the profile read in catalog (day-arc) order; opening the picker
// does not fetch. The list is stored in that same order whatever order the
// operator clicked (gate d27a), so the chips here follow it too.

export function PlaceFamilyPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (families: string[]) => void;
  disabled?: boolean;
}) {
  const { profile } = usePlaceContext();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const families = profile.families;
  const max = profile.fieldLimits.familiesPerPlaceMax;

  const bySlug = useMemo(() => {
    const map = new Map<string, PlaceFamilyOption>();
    for (const f of families) map.set(f.slug, f);
    return map;
  }, [families]);

  const selected = useMemo(() => new Set(value), [value]);

  // Picked chips in catalog order, the order the door stores.
  const ordered = useMemo(() => {
    const rank = new Map(families.map((f, i) => [f.slug, i] as const));
    return [...value].sort((a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999));
  }, [families, value]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return families;
    return families.filter(
      (f) => f.label.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q),
    );
  }, [families, query]);

  const atLimit = value.length >= max;

  const toggle = (slug: string) => {
    if (selected.has(slug)) {
      onChange(value.filter((item) => item !== slug));
    } else if (value.length < max) {
      onChange([...value, slug]);
    }
  };

  const chipFor = (slug: string) => {
    const f = bySlug.get(slug);
    return f ? `${f.emoji} ${f.label}` : slug.replace(/_/g, " ");
  };

  return (
    <div className="-mx-1.5 flex-1 py-2">
      {/* Read-only chips: removing is unchecking in the Edit modal (MESITA-2934). */}
      <ul className="flex flex-wrap items-center gap-1.5">
        {ordered.map((slug) => (
          <li key={slug}>
            <span className="border-border bg-foreground/[0.06] text-foreground/90 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium">
              {chipFor(slug)}
            </span>
          </li>
        ))}
        <li>
          <button
            type="button"
            disabled={disabled || families.length === 0}
            onClick={() => {
              if (disabled) return;
              setOpen(true);
              setQuery("");
            }}
            className={`inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:border-foreground/40 hover:text-foreground disabled:opacity-50 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`}
          >
            {value.length > 0 ? <Pencil className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {value.length > 0 ? "Edit" : "Add families"}
          </button>
        </li>
        {ordered.length === 0 ? (
          <li className="text-muted-foreground text-xs">
            {t("profile.familiesNone")}
          </li>
        ) : null}
      </ul>

      {open ? (
        <FamiliesModal
          query={query}
          onQueryChange={setQuery}
          visible={visible}
          selected={selected}
          atLimit={atLimit}
          valueCount={value.length}
          max={max}
          onToggle={toggle}
          onClose={() => {
            setOpen(false);
            setQuery("");
          }}
        />
      ) : null}
    </div>
  );
}

function FamiliesModal({
  query,
  onQueryChange,
  visible,
  selected,
  atLimit,
  valueCount,
  max,
  onToggle,
  onClose,
}: {
  query: string;
  onQueryChange: (v: string) => void;
  visible: PlaceFamilyOption[];
  selected: Set<string>;
  atLimit: boolean;
  valueCount: number;
  max: number;
  onToggle: (slug: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  // MESITA-6029: Tab stays in the box, Escape closes it, and focus goes back
  // to the button that opened it (the search field takes it on open).
  const box = useRef<HTMLDivElement | null>(null);
  useModalKeys(box, true, onClose);
  useReturnFocus();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="border-border bg-card shadow-elev flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border sm:max-h-[85dvh] sm:rounded-2xl"
        ref={box}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t("profile.familiesTitle")}
      >
        <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">{t("profile.familiesTitle")}</h3>
            <p className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
              {t("profile.familiesLine", { count: valueCount, max })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`text-muted-foreground hover:text-foreground hover:bg-muted -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full transition ${FOCUS_RING_CLASS}`}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-border focus-within:border-foreground/40 focus-within:bg-muted/40 flex items-center gap-2 border-b px-4 transition-colors sm:py-2.5">
          <Search className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            aria-label={t("profile.familiesSearch")}
            placeholder={t("profile.familiesSearch")}
            className="placeholder:text-muted-foreground min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none sm:min-h-0 sm:text-sm"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <p className="text-muted-foreground px-4 py-10 text-center text-sm">
              {t("profile.familiesNoMatch")}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-0.5 px-2 py-1 sm:grid-cols-3 lg:grid-cols-4">
              {visible.map((f) => {
                const isOn = selected.has(f.slug);
                return (
                  <button
                    key={f.slug}
                    type="button"
                    aria-pressed={isOn}
                    disabled={!isOn && atLimit}
                    onClick={() => onToggle(f.slug)}
                    title={f.slug}
                    className={
                      `hover:bg-muted/60 flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition sm:min-h-0 ${FOCUS_RING_CLASS} ` +
                      (isOn ? "bg-muted/40" : "") +
                      (!isOn && atLimit ? " cursor-not-allowed opacity-40" : "")
                    }
                  >
                    <span
                      className={
                        "border-border flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border " +
                        (isOn ? "bg-action-business text-action-business-foreground border-transparent" : "bg-card")
                      }
                    >
                      {isOn ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {f.emoji} {f.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-border flex items-center justify-end border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3">
          <button
            type="button"
            onClick={onClose}
            className={`bg-action-business text-action-business-foreground inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold transition hover:opacity-90 active:scale-[0.98] sm:w-auto ${FOCUS_RING_CLASS}`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useMemo, useRef, useState } from "react";
import { Check, Pencil, Plus, Search, X } from "lucide-react";
import { usePlaceContext } from "./PlaceContext";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "@/lib/ui-classes";
import { useModalKeys, useReturnFocus } from "@/lib/use-modal-keys";
import type { PlaceTagFacet, PlaceTagOption } from "./actions";
import { useLanguage, useT } from "@/i18n/useT";

/** A tag as the console's language names it: Spanish when the catalog has
 *  it, else English. Display only; the picker stores the slug. */
function tagLabel(tag: PlaceTagOption, language: string): string {
  return language === "es-MX" && tag.label_es ? tag.label_es : tag.label_en;
}

// Atlas-catalog multi-select for place tags. The catalog arrives on the
// profile read. Opening the picker does not fetch.

export function PlaceTagsPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  disabled?: boolean;
}) {
  const { profile } = usePlaceContext();
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const facets = profile.facets;
  const tags = profile.tags;
  const max = profile.fieldLimits.tagsPerPlaceMax;

  const openModal = () => {
    if (disabled) return;
    setOpen(true);
    setQuery("");
  };

  const bySlug = useMemo(() => {
    const map = new Map<string, PlaceTagOption>();
    for (const tag of tags) map.set(tag.slug, tag);
    return map;
  }, [tags]);

  const selected = useMemo(() => new Set(value), [value]);

  const groups = useMemo(() => {
    const byFacet = new Map<string, PlaceTagOption[]>();
    for (const tag of tags) {
      const list = byFacet.get(tag.facet) ?? [];
      list.push(tag);
      byFacet.set(tag.facet, list);
    }
    return facets
      .map((facet) => ({ facet, rows: byFacet.get(facet.slug) ?? [] }))
      .filter((group) => group.rows.length > 0);
  }, [facets, tags]);

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => ({
        facet: group.facet,
        rows: group.rows.filter(
          (tag) =>
            tag.label_en.toLowerCase().includes(q) ||
            tag.label_es.toLowerCase().includes(q) ||
            tag.slug.toLowerCase().includes(q),
        ),
      }))
      .filter((group) => group.rows.length > 0);
  }, [groups, query]);

  const atLimit = value.length >= max;

  const toggle = (slug: string) => {
    if (selected.has(slug)) {
      onChange(value.filter((item) => item !== slug));
    } else if (value.length < max) {
      onChange([...value, slug]);
    }
  };

  // The chip reads in the console's language; the saved value is the slug.
  const labelFor = (slug: string) => {
    const tag = bySlug.get(slug);
    return tag ? tagLabel(tag, language) : slug.replace(/_/g, " ");
  };

  return (
    <div className="-mx-1.5 flex-1 py-2">
      {/* Read-only chips: removing is unchecking in the Edit modal (MESITA-2934). */}
      <ul className="flex flex-wrap items-center gap-1.5">
        {value.map((slug) => (
          <li key={slug}>
            <span className="border-border bg-foreground/[0.06] text-foreground/90 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium">
              {labelFor(slug)}
            </span>
          </li>
        ))}
        <li>
          <button
            type="button"
            disabled={disabled}
            onClick={openModal}
            className={`inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:border-foreground/40 hover:text-foreground disabled:opacity-50 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`}
          >
            {value.length > 0 ? <Pencil className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {value.length > 0 ? "Edit" : "Add tags"}
          </button>
        </li>
      </ul>

      {open ? (
        <TagsModal
          query={query}
          onQueryChange={setQuery}
          visibleGroups={visibleGroups}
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

function TagsModal({
  query,
  onQueryChange,
  visibleGroups,
  selected,
  atLimit,
  valueCount,
  max,
  onToggle,
  onClose,
}: {
  query: string;
  onQueryChange: (v: string) => void;
  visibleGroups: { facet: PlaceTagFacet; rows: PlaceTagOption[] }[];
  selected: Set<string>;
  atLimit: boolean;
  valueCount: number;
  max: number;
  onToggle: (slug: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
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
        aria-label={t("profile.tagsTitle")}
      >
        <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">{t("profile.tagsTitle")}</h3>
            <p className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
              {t("profile.tagsLine", { count: valueCount, max })}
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
            aria-label={t("profile.tagsSearch")}
            placeholder={t("profile.tagsSearch")}
            className="placeholder:text-muted-foreground min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none sm:min-h-0 sm:text-sm"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {visibleGroups.length === 0 ? (
            <p className="text-muted-foreground px-4 py-10 text-center text-sm">
              {t("profile.tagsNoMatch")}
            </p>
          ) : (
            visibleGroups.map((group) => (
              <div key={group.facet.slug} className="border-border border-b last:border-b-0">
                <p className="text-muted-foreground bg-muted sticky top-0 z-10 px-4 py-2 type-label font-semibold tracking-[0.12em] uppercase">
                  {group.facet.emoji} {language === "es-MX" && group.facet.label_es ? group.facet.label_es : group.facet.label_en}
                </p>
                <div className="grid grid-cols-1 gap-0.5 px-2 py-1 sm:grid-cols-2 lg:grid-cols-3">
                  {group.rows.map((tag) => {
                    const isOn = selected.has(tag.slug);
                    return (
                      <button
                        key={tag.slug}
                        type="button"
                        aria-pressed={isOn}
                        disabled={!isOn && atLimit}
                        onClick={() => onToggle(tag.slug)}
                        title={tag.slug}
                        className={
                          `hover:bg-muted/60 flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition sm:min-h-0 ${FOCUS_RING_CLASS} ` +
                          (isOn ? "bg-muted/40" : "") +
                          (!isOn && atLimit ? " cursor-not-allowed opacity-40" : "")
                        }
                      >
                        <span
                          className={
                            "border-border flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border " +
                            (isOn
                              ? "bg-action-business text-action-business-foreground border-transparent"
                              : "bg-card")
                          }
                        >
                          {isOn ? <Check className="h-3 w-3" /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{tagLabel(tag, language)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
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

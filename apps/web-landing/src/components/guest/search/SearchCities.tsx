"use client";

import { useEffect, useRef, useState } from "react";
import {
  Building2,
  Castle,
  ChevronDown,
  Church,
  Landmark,
  MapPin,
  Mountain,
  Palmtree,
  Sun,
  Waves,
  type LucideIcon,
} from "lucide-react";

import { CONTINENTS, type City, type CityIcon } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// THE CITIES SHORTCUT, FROM md (MESITA-6504; the design's "Jump to a city"):
// a white pill over the map's top right. It opens a panel with a tab per
// continent; under it each country is a small heading with its own colour
// over its city names (MESITA-6562); picking one flies the map there and closes the panel. The pill
// then names the city until the guest moves the map away. Names only, no
// counts (lib/cities.ts).
const ICONS: Record<CityIcon, LucideIcon> = {
  mountain: Mountain,
  landmark: Landmark,
  church: Church,
  waves: Waves,
  palm: Palmtree,
  building: Building2,
  castle: Castle,
  sun: Sun,
};

export function SearchCities({
  city,
  onPick,
}: {
  /** The city the map was last sent to, while it is still there. */
  city: City | null;
  onPick: (city: City) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // A press outside or Escape closes the panel.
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
    <div
      ref={rootRef}
      className="absolute top-4 right-4 z-20 hidden flex-col items-end gap-2.5 md:flex"
      data-search-cities
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="bg-card text-foreground focus-visible:ring-primary inline-flex h-12 items-center gap-2.5 rounded-full pr-4 pl-3.5 text-base font-semibold shadow-[0_6px_20px_rgba(0,0,0,0.18)] transition outline-none focus-visible:ring-2 active:scale-[0.98]"
      >
        <MapPin className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
        <span>{city?.name ?? t("guest.search.cities.button")}</span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")}
          strokeWidth={2.4}
          aria-hidden
        />
      </button>
      {open && (
        <CitiesPanel
          cityId={city?.id ?? null}
          onPick={(c) => {
            onPick(c);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** THE CITIES LIST (MESITA-6562), one panel for Search's Cities pill and
 *  Home's city box (MESITA-6564): a tab per continent, each country a small
 *  heading in its colour over its cities. */
export function CitiesPanel({
  cityId,
  onPick,
  hint,
  className,
}: {
  /** The city now chosen, tinted in the list. */
  cityId: string | null;
  onPick: (city: City) => void;
  /** The line under the title; Search's "the map flies there" by default. */
  hint?: string;
  className?: string;
}) {
  const t = useT();
  const [continentId, setContinentId] = useState(
    () => CONTINENTS.find((k) => k.countries.some((n) => n.cities.some((c) => c.id === cityId)))?.id ?? CONTINENTS[0].id,
  );
  const continent = CONTINENTS.find((c) => c.id === continentId) ?? CONTINENTS[0];
  return (
    <section
      role="dialog"
      aria-label={t("guest.search.cities.title")}
      className={cn("bg-card flex w-[400px] max-w-[calc(100vw-2rem)] flex-col gap-3.5 rounded-3xl p-[18px] shadow-[0_12px_40px_rgba(0,0,0,0.2)]", className)}
    >
      <div className="flex flex-col gap-0.5 px-1">
        <h2 className="text-foreground text-lg font-bold">
          {t("guest.search.cities.title")}
        </h2>
        <p className="text-muted-foreground text-[13px]">
          {hint ?? t("guest.search.cities.hint")}
        </p>
      </div>
      <div role="tablist" className="flex gap-1">
        {CONTINENTS.map((c) => {
          const on = c.id === continent.id;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setContinentId(c.id)}
              className={cn(
                "focus-visible:ring-primary h-11 rounded-xl px-3.5 text-[15px] font-semibold transition outline-none focus-visible:ring-2",
                on
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(c.labelKey)}
            </button>
          );
        })}
      </div>
      <div className="-mx-1 flex max-h-[min(60vh,460px)] flex-col gap-3 overflow-y-auto px-1">
        {continent.countries.map((country) => (
          <section key={country.id} className="flex flex-col gap-1">
            <h3 className="text-muted-foreground flex items-center gap-2 px-1 text-[12px] font-semibold tracking-[0.04em] uppercase">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: country.color }}
                aria-hidden
              />
              {t(country.labelKey)}
            </h3>
            <ul role="list" className="grid grid-cols-2 gap-1">
              {country.cities.map((c) => {
                const Icon = ICONS[c.icon];
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onPick(c);
                                              }}
                      className={cn(
                        "hover:bg-muted focus-visible:ring-primary flex h-12 w-full items-center gap-3 rounded-[14px] px-2 text-left transition outline-none focus-visible:ring-2",
                        cityId === c.id && "bg-muted",
                      )}
                    >
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                        style={{ background: country.color }}
                      >
                        <Icon className="h-5 w-5 text-white" strokeWidth={1.7} aria-hidden />
                      </span>
                      <span className="text-foreground min-w-0 truncate text-[15px] font-semibold">
                        {c.name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

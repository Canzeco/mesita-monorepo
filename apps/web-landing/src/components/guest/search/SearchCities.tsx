"use client";

import { useEffect, useRef, useState } from "react";
import {
  Building2,
  Castle,
  Check,
  ChevronDown,
  ChevronRight,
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
// on the map's top left since MESITA-6571 (the Round 4 board R4Search), a
// 40px dark pill (#141414, white words and icons, MESITA-6613, like the
// phone app's): a pin, the city ("Monterrey" by default, the page's
// `label`), a chevron. It opens a panel with a tab per
// continent; under it each country is a small heading with its own colour
// over its city names (MESITA-6562); picking one flies the map there and
// closes the panel. The box then names the city until the guest moves the
// map away. Names only, no counts (lib/cities.ts).
export const CITY_ICONS: Record<CityIcon, LucideIcon> = {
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
  label,
  onPick,
}: {
  /** The city the map was last sent to, while it is still there. */
  city: City | null;
  /** What the box reads: the picked city, else the active one, else
   *  Monterrey (SearchClient's `cityLabel`). */
  label: string;
  onPick: (city: City) => void;
}) {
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
      className="relative flex shrink-0"
      data-search-cities
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="focus-visible:ring-primary shadow-float inline-flex h-12 items-center gap-2 rounded-[12px] border border-transparent bg-[#141414] px-3.5 text-sm font-semibold text-white transition outline-none hover:bg-[#2a2a2a] focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]"
      >
        <MapPin className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
        <span>{label}</span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-white transition-transform", open && "rotate-180")}
          strokeWidth={2.4}
          aria-hidden
        />
      </button>
      {open && (
        <CitiesModal
          cityId={city?.id ?? null}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            onPick(c);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** THE CITY MODAL (MESITA-6681, Pato: "make the countries box bigger, it
 *  must be a pop up modal"): the list, 720px wide with three columns of
 *  cities, centred over a dimmed window; a click outside or Escape closes. */
export function CitiesModal({
  cityId,
  onPick,
  onClose,
}: {
  cityId: string | null;
  onPick: (city: City) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-cities-modal
    >
      <CitiesPanel cityId={cityId} onPick={onPick} wide className="w-[720px] p-6" />
    </div>
  );
}

/** THE CITIES LIST (MESITA-6562), one panel for Search's Cities pill and
 *  Home's city box (MESITA-6564): a tab per continent, each country a small
 *  heading in its colour over its cities. */
export function CitiesPanel({
  cityId,
  onPick,
  className,
  wide = false,
}: {
  /** Three columns, a taller list: the modal's. */
  wide?: boolean;
  /** The city now chosen, tinted in the list. */
  cityId: string | null;
  onPick: (city: City) => void;
  /** The line under the title; Search's "the map flies there" by default. */
  className?: string;
}) {
  const t = useT();
  const [continentId, setContinentId] = useState(
    () => CONTINENTS.find((k) => k.countries.some((n) => n.cities.some((c) => c.id === cityId)))?.id ?? CONTINENTS[0].id,
  );
  const continent = CONTINENTS.find((c) => c.id === continentId) ?? CONTINENTS[0];
  return (
    // CLEANER (MESITA-6664, Pato: "the city selector must be cleaner"): no
    // title or sub-line; underlined continent tabs, the chosen city bold with
    // a check. The country dots and the city icon circles stay (MESITA-6670,
    // Pato: "keep the icons for the countries too").
    <section
      role="dialog"
      aria-label={t("guest.search.cities.title")}
      className={cn("border-border bg-card flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border p-4 shadow-[0_12px_40px_rgba(0,0,0,0.2)]", className)}
    >
      <div role="tablist" className="border-border flex gap-5 border-b px-2">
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
                "focus-visible:ring-primary -mb-px h-11 border-b-2 text-[15px] font-semibold transition outline-none focus-visible:ring-2",
                on ? "border-foreground text-foreground" : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {t(c.labelKey)}
            </button>
          );
        })}
      </div>
      <div className={cn("-mx-1 flex max-h-[min(60vh,460px)] flex-col gap-3 overflow-y-auto px-1", wide && "max-h-[min(70vh,640px)]")}>
        {continent.countries.map((country) => (
          <section key={country.id} className="flex flex-col gap-0.5">
            <h3 className="text-muted-foreground flex items-center gap-2 px-2 text-[12px] font-semibold tracking-[0.04em] uppercase">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: country.color }} aria-hidden />
              {t(country.labelKey)}
            </h3>
            <ul role="list" className={cn("grid grid-cols-2 gap-x-1", wide && "sm:grid-cols-3")}>
              {country.cities.map((c) => {
                const on = cityId === c.id;
                const Icon = CITY_ICONS[c.icon];
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-current={on || undefined}
                      onClick={() => onPick(c)}
                      className={cn(
                        "hover:bg-muted focus-visible:ring-primary text-foreground flex h-12 w-full items-center gap-3 rounded-[10px] px-2 text-left text-[15px] transition outline-none focus-visible:ring-2",
                        on ? "font-bold" : "font-medium",
                      )}
                    >
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                        style={{ background: country.color }}
                        aria-hidden
                      >
                        <Icon className="h-5 w-5 text-white" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      {on ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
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

/** Every city in one row, Mexico's first, Monterrey leading. */
const CHIP_CITIES: { city: City; color: string }[] = (() => {
  const all = CONTINENTS.flatMap((ct) =>
    ct.countries.flatMap((country) =>
      country.cities.map((city) => ({ city, color: country.color, mx: country.id === "mx" })),
    ),
  );
  const rank = (x: { city: City; mx: boolean }) =>
    x.city.id === "monterrey" ? 0 : x.mx ? 1 : 2;
  return [...all].sort((a, b) => rank(a) - rank(b)).map(({ city, color }) => ({ city, color }));
})();

/** THE CITY CHIPS, FROM md (MESITA-6690, Pato 2026-12-11: "put the cities
 *  below as if those were categories"): under the search bar, a row of white
 *  pills that scrolls sideways, each a city's mark in its country's colour
 *  and its name; the city the map is in is ink. A tap flies the map there
 *  (as the city modal's pick). The last pill, All cities, opens the modal.
 *  Below md the dark city button stays. */
export function CityChips({
  activeId,
  onPick,
}: {
  /** The city the map is in, or null when the guest has moved away. */
  activeId: string | null;
  onPick: (city: City) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const pill =
    "shadow-float focus-visible:ring-primary inline-flex h-10 shrink-0 items-center gap-2 rounded-full pr-3.5 pl-1.5 text-sm font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 active:scale-[0.98]";
  return (
    <nav
      aria-label={t("guest.search.cities.title")}
      className="scrollbar-hide flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain py-1"
      data-search-city-chips
    >
      {CHIP_CITIES.map(({ city, color }) => {
        const on = city.id === activeId;
        const Icon = CITY_ICONS[city.icon];
        return (
          <button
            key={city.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(city)}
            className={cn(
              pill,
              on ? "bg-[#141414] text-white" : "bg-card text-foreground hover:bg-soft",
            )}
          >
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
              style={{ background: color }}
              aria-hidden
            >
              <Icon className="h-4 w-4 text-white" strokeWidth={1.8} />
            </span>
            {city.name}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn(pill, "bg-card text-foreground hover:bg-soft pl-3.5")}
      >
        {t("guest.search.cities.all")}
        <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden />
      </button>
      {open && (
        <CitiesModal
          cityId={activeId}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            onPick(c);
            setOpen(false);
          }}
        />
      )}
    </nav>
  );
}

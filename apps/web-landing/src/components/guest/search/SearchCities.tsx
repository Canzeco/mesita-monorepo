"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, MapPin } from "lucide-react";

import { CONTINENTS, flagEmoji, type City } from "@/lib/cities";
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
/** A CITY'S MARK IS ITS COUNTRY'S FLAG (MESITA-6705, Pato: "don't use an
 *  icon … with the flag as background"): a circle the flag fills, a thin
 *  ring so a white flag still has an edge. The flag is the system's flag
 *  emoji, drawn larger than the circle and clipped. */
export function CityFlag({
  countryId,
  size = 36,
  className,
}: {
  countryId: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#f2f2f2] ring-1 ring-black/10",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <span className="leading-none select-none" style={{ fontSize: Math.round(size * 1.45) }}>
        {flagEmoji(countryId)}
      </span>
    </span>
  );
}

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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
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
 *  heading in its colour over its cities (MESITA-6705: one grid, each city
 *  wearing its country's flag). */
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
      className={cn("border-border bg-card flex max-h-full min-h-0 w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border p-4 shadow-[0_12px_40px_rgba(0,0,0,0.2)]", className)}
    >
      <div role="tablist" className="border-border flex shrink-0 gap-5 overflow-x-auto border-b px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                "focus-visible:ring-primary -mb-px h-11 shrink-0 border-b-2 text-[15px] font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2",
                on ? "border-foreground text-foreground" : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {t(c.labelKey)}
            </button>
          );
        })}
      </div>
      {/* NOT ENOUGH ROOM (MESITA-6705, Pato: "make scrollbar always visible"):
          the list takes what the panel leaves and scrolls, its scrollbar
          drawn always (no overlay that hides). */}
      <div
        className={cn(
          "-mr-2 flex min-h-0 flex-1 flex-col overflow-y-scroll pr-1",
          "[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#c8c8c8] [&::-webkit-scrollbar-track]:bg-transparent",
          wide ? "max-h-[min(70vh,640px)]" : "max-h-[min(60vh,460px)]",
        )}
        data-cities-list
      >
        {/* ONE GRID PER CONTINENT (MESITA-6705, Pato: "don't divide by
            countries"): the flag says the country. */}
        <ul role="list" className={cn("grid grid-cols-2 gap-x-1", wide && "sm:grid-cols-3")}>
          {continent.countries.flatMap((country) =>
            country.cities.map((c) => {
              const on = cityId === c.id;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={on || undefined}
                    onClick={() => onPick(c)}
                    title={t(country.labelKey)}
                    className={cn(
                      "hover:bg-muted focus-visible:ring-primary text-foreground flex h-12 w-full items-center gap-3 rounded-[10px] px-2 text-left text-[15px] transition outline-none focus-visible:ring-2",
                      on ? "font-bold" : "font-medium",
                    )}
                  >
                    <CityFlag countryId={country.id} />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {on ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
                  </button>
                </li>
              );
            }),
          )}
        </ul>
      </div>
    </section>
  );
}

/** Every country with cities, in the panel's order, Mexico first. */
const CHIP_COUNTRIES = (() => {
  const all = CONTINENTS.flatMap((ct) => ct.countries).filter((c) => c.cities.length > 0);
  return [...all].sort((a, b) => (a.id === "mx" ? -1 : b.id === "mx" ? 1 : 0));
})();

/** The country a city belongs to. */
function countryOfCity(cityId: string | null): string | null {
  if (!cityId) return null;
  return CHIP_COUNTRIES.find((c) => c.cities.some((city) => city.id === cityId))?.id ?? null;
}

/** THE CITY CHIPS, FROM md (MESITA-6690, Pato 2026-12-11: "put the cities
 *  below as if those were categories"): under the search bar, a row of white
 *  pills that scrolls sideways, each its country's flag (MESITA-6705)
 *  and its name; the city the map is in is ink. A tap flies the map there
 *  (as the city modal's pick). The last pill, All cities, opens the modal.
 *  THE COUNTRY MENU (MESITA-6706, Pato: "a la izquierda en paises add como un
 *  menu … para seleccionar el pais en vez de tener que scrollear toda la
 *  barra"): at the row's left, a pill with the country's flag, its name and
 *  a chevron, over a native select; the row shows only that country's
 *  cities. It starts on the map's city's country, else Mexico.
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
  const [picked, setPicked] = useState<string | null>(null);
  const countryId = picked ?? countryOfCity(activeId) ?? "mx";
  const country = CHIP_COUNTRIES.find((c) => c.id === countryId) ?? CHIP_COUNTRIES[0];
  const pill =
    "shadow-float focus-visible:ring-primary inline-flex h-10 shrink-0 items-center gap-2 rounded-full pr-3.5 pl-1.5 text-sm font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 active:scale-[0.98]";
  return (
    <div className="flex min-w-0 items-center gap-2 py-1" data-search-city-chips>
      <label
        className={cn(
          pill,
          "bg-card text-foreground hover:bg-soft relative cursor-pointer focus-within:ring-2 focus-within:ring-[#141414]",
        )}
      >
        <CityFlag countryId={country.id} size={28} />
        {t(country.labelKey)}
        <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden />
        <select
          aria-label={t("guest.search.cities.country")}
          value={country.id}
          onChange={(e) => setPicked(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
          data-search-country-select
        >
          {CHIP_COUNTRIES.map((c) => (
            <option key={c.id} value={c.id}>
              {`${flagEmoji(c.id)} ${t(c.labelKey)}`}
            </option>
          ))}
        </select>
      </label>
      <span aria-hidden className="h-6 w-px shrink-0 bg-black/10" />
      <nav
        aria-label={t("guest.search.cities.title")}
        className="scrollbar-hide flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overscroll-x-contain py-1"
      >
        {country.cities.map((city) => {
          const on = city.id === activeId;
          return (
            <button
              key={city.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(city)}
              className={cn(
                pill,
                "pl-3.5",
                on ? "bg-[#141414] text-white" : "bg-card text-foreground hover:bg-soft",
              )}
            >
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
      </nav>
      {open && (
        <CitiesModal
          cityId={activeId}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            setPicked(countryOfCity(c.id));
            onPick(c);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, MapPin, X } from "lucide-react";

import { CONTINENTS, flagEmoji, type City, type Country } from "@/lib/cities";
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

/** The city with that id and its country. */
function findCity(cityId: string | null): { city: City; country: Country } | null {
  if (!cityId) return null;
  for (const ct of CONTINENTS)
    for (const country of ct.countries) {
      const city = country.cities.find((c) => c.id === cityId);
      if (city) return { city, country };
    }
  return null;
}

/** A CITY'S COLOURED ICON (MESITA-6711, Pato: "each city with colored icon"):
 *  a rounded square in its country's colour holding the country's flag. */
export function CityIcon({ country, size = 40 }: { country: Country; size?: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-[12px]"
      style={{ width: size, height: size, background: country.color }}
    >
      <span className="leading-none select-none" style={{ fontSize: Math.round(size * 0.55) }}>
        {flagEmoji(country.id)}
      </span>
    </span>
  );
}

/** THE CITY MENU, FROM md (MESITA-6711, Pato 2026-12-11: "Menu, you select
 *  the CITY, not country … then the lateral menu of all cities in the
 *  world"): under the search bar, one white pill, the city's coloured icon,
 *  its name and a chevron. A tap opens the side panel (CitiesSidePanel).
 *  It replaces MESITA-6690's city chips and MESITA-6706's country select.
 *  Below md the dark city button stays. */
export function CityChips({
  activeId,
  label,
  onPick,
}: {
  /** The city the map is in, or null when the guest has moved away. */
  activeId: string | null;
  /** The city the bar names (SearchClient's `cityLabel`). */
  label: string;
  onPick: (city: City) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const found = findCity(activeId);
  return (
    <div className="flex min-w-0 items-center py-1" data-search-city-chips>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("guest.search.cities.title")}
        className="shadow-float bg-card text-foreground hover:bg-soft focus-visible:ring-primary inline-flex h-11 shrink-0 items-center gap-2.5 rounded-full pr-4 pl-1.5 text-[15px] font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 active:scale-[0.98]"
      >
        {found ? <CityIcon country={found.country} size={32} /> : <MapPin className="ml-2 h-4 w-4" aria-hidden />}
        {label}
        <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden />
      </button>
      {open && (
        <CitiesSidePanel
          cityId={activeId}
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

/** THE CITIES SIDE PANEL (MESITA-6711): a white column the window's height,
 *  sliding in beside the side menu (from its 244px edge), the rest of the
 *  window dimmed. A title and a close button, the continent tabs, then every
 *  city of the continent as a row: its coloured icon, the city, the country
 *  under it; the city the map is in is bold with a check. Escape or a click
 *  on the dimmed side closes it; a pick flies the map there. */
export function CitiesSidePanel({
  cityId,
  onPick,
  onClose,
}: {
  cityId: string | null;
  onPick: (city: City) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [continentId, setContinentId] = useState(
    () => CONTINENTS.find((k) => k.countries.some((n) => n.cities.some((c) => c.id === cityId)))?.id ?? CONTINENTS[0].id,
  );
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const continent = CONTINENTS.find((c) => c.id === continentId) ?? CONTINENTS[0];
  return (
    <div
      className={cn("fixed inset-0 z-[60] transition-colors duration-200", shown ? "bg-black/35" : "bg-black/0")}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-cities-side-panel
    >
      <section
        role="dialog"
        aria-label={t("guest.search.cities.title")}
        className={cn(
          "bg-card absolute inset-y-0 left-0 flex w-[400px] max-w-[calc(100vw-2rem)] flex-col shadow-[12px_0_40px_rgba(0,0,0,0.18)] transition-transform duration-200 ease-out md:left-[244px]",
          shown ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <header className="flex shrink-0 items-center justify-between px-6 pt-6 pb-3">
          <h2 className="text-[22px] font-extrabold tracking-[-0.02em]">{t("guest.search.cities.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("guest.search.cities.close")}
            className="hover:bg-muted focus-visible:ring-primary flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-2"
          >
            <X className="h-5 w-5" strokeWidth={2.2} aria-hidden />
          </button>
        </header>
        <div role="tablist" className="border-border flex shrink-0 gap-5 overflow-x-auto border-b px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
        <ul
          role="list"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-scroll px-3 py-3 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#c8c8c8] [&::-webkit-scrollbar-track]:bg-transparent"
          data-cities-list
        >
          {continent.countries.flatMap((country) =>
            country.cities.map((c) => {
              const on = cityId === c.id;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={on || undefined}
                    onClick={() => onPick(c)}
                    className={cn(
                      "hover:bg-muted focus-visible:ring-primary text-foreground flex h-[60px] w-full items-center gap-3.5 rounded-[12px] px-3 text-left transition outline-none focus-visible:ring-2",
                      on && "bg-soft",
                    )}
                  >
                    <CityIcon country={country} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={cn("truncate text-[16px]", on ? "font-bold" : "font-semibold")}>{c.name}</span>
                      <span className="text-muted-foreground truncate text-[13px]">{t(country.labelKey)}</span>
                    </span>
                    {on ? <Check className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
                  </button>
                </li>
              );
            }),
          )}
        </ul>
      </section>
    </div>
  );
}

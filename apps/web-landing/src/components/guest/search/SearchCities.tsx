"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, MapPin, Menu, X } from "lucide-react";

import { CONTINENTS, flagEmoji, type City, type Country } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// THE CITIES SHORTCUT, FROM md (MESITA-6504; the design's "Jump to a city"):
// on the map's top left (MESITA-6571, the Round 4 board R4Search), a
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
function CityFlag({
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
  inHeader = false,
}: {
  /** In the phone's Mesita header (MESITA-6847): 40px tall, no shadow. */
  inHeader?: boolean;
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
        className={cn(
          "focus-visible:ring-primary inline-flex items-center",
          inHeader ? "h-10 rounded-full" : "shadow-float h-12 rounded-[12px]",
          "gap-2 border border-transparent bg-[#141414] px-3.5 text-sm font-semibold text-white transition outline-none hover:bg-[#2a2a2a] focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
        )}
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
function CitiesModal({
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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(23,23,23,0.55)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-[6px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-cities-modal
    >
      <CitiesPanel cityId={cityId} onPick={onPick} wide onClose={onClose} className="w-[720px] p-6" />
    </div>
  );
}

/** THE CITIES LIST (MESITA-6562), one panel for Search's Cities pill and
 *  Home's city box (MESITA-6564): a tab per continent, each country a small
 *  heading in its colour over its cities (MESITA-6705: one grid, each city
 *  wearing its country's flag). */
function CitiesPanel({
  cityId,
  onPick,
  className,
  wide = false,
  onClose,
}: {
  /** The modal's close; with it the panel draws its title, line and close. */
  onClose?: () => void;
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
    // Pato: "keep the icons for the countries too"). The Design canvas's
    // look (MESITA-6949): a white sheet, continent tabs as pills (wine
    // when chosen); the modal adds the title, the line and a round close.
    <section
      role="dialog"
      aria-label={t("guest.search.cities.title")}
      className={cn("relative flex max-h-full min-h-0 w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-[24px] bg-white p-4 shadow-[0_24px_64px_rgba(0,0,0,0.35)]", className)}
    >
      {onClose ? (
        <>
          <button
            type="button"
            aria-label={t("guest.search.cities.close")}
            onClick={onClose}
            className="absolute top-4 right-4 flex size-9 items-center justify-center rounded-full bg-[#f2f2f0] text-[#171717] transition outline-none hover:bg-[#e8e8e5] focus-visible:ring-2 focus-visible:ring-[#171717]"
          >
            <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
          <div className="flex flex-col gap-1 pr-12">
            <h2 className="text-[22px] leading-7 font-extrabold tracking-[-0.02em] text-[#171717]">{t("guest.search.cities.title")}</h2>
            <p className="text-sm text-[#5c5c5c]">{t("guest.search.cities.hint")}</p>
          </div>
        </>
      ) : null}
      <div role="tablist" className="flex shrink-0 gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                "h-9 shrink-0 rounded-full px-3.5 text-[13.5px] font-bold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-1",
                on ? "bg-[#171717] text-white" : "border border-[#dcdcd8] bg-white text-[#171717] hover:bg-[#f6f6f4]",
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

/** A CITY'S COLOURED ICON (MESITA-6711, Pato: "each city with colored icon"):
 *  a rounded square in its country's colour holding the country's flag. */
function CityIcon({ country, size = 40 }: { country: Country; size?: number }) {
  // A round flag (MESITA-6739): the flag emoji blown up and clipped to a
  // circle, the country colour behind it where a system has no flag emoji.
  // No mark on top (MESITA-6744, Pato: "remove the stupid building icons").
  return (
    <span
      aria-hidden
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full"
      style={{ width: size, height: size, background: country.color }}
    >
      <span
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 leading-none select-none"
        style={{ fontSize: Math.round(size * 1.75) }}
      >
        {flagEmoji(country.id)}
      </span>
    </span>
  );
}

/** THE CITY LINE, FROM md (MESITA-6739, Pato 2026-12-11: "MENU,
 *  guadalajara, monterrey, ciudad de mexico … list all in one line; we use
 *  a menu because the lateral menu is too long"): under the search bar, one
 *  line of white pills that scrolls sideways. First "Menu", which drops a
 *  list of every city with its country; then one pill per city, its round
 *  flag icon and its name; the city the map is in is dark. A pick flies the
 *  map there. It replaces MESITA-6717's cities column. Below md the dark
 *  city button stays. */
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
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const all = CONTINENTS.flatMap((continent) => continent.countries.flatMap((country) => country.cities.map((c) => ({ c, country }))));
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", down);
    };
  }, [open]);
  // The line centres its city: the page's opening one at once (a stored one
  // arrives a moment late), then each pick, sliding (MESITA-7174, Pato: "when
  // i select a city, automatically center that horizontally"). Moving the map
  // never scrolls it.
  const picked = useRef(false);
  const centre = (id: string, behavior: ScrollBehavior) => {
    const el = line.current;
    const on = el?.querySelector<HTMLElement>(`[data-city="${id}"]`);
    if (el && on) el.scrollTo({ left: on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2, behavior });
  };
  // Until the first pick, again each time the row's width settles: the places
  // column docks after the first paint and narrows it (MESITA-7179).
  useEffect(() => {
    const el = line.current;
    if (!el || !activeId) return;
    const seat = () => {
      if (!picked.current) centre(activeId, "instant");
    };
    seat();
    const width = new ResizeObserver(seat);
    width.observe(el);
    return () => width.disconnect();
  }, [activeId]);
  const pick = (c: City) => {
    picked.current = true;
    centre(c.id, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
    onPick(c);
  };
  const pill =
    "shadow-float inline-flex h-11 shrink-0 items-center gap-2 rounded-full text-[15px] font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]";
  return (
    <div ref={box} className="relative min-w-0" data-search-city-chips>
      <div className="flex min-w-0 items-center gap-2 py-2 pl-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          className={cn(pill, "bg-card text-foreground hover:bg-soft px-4", open && "bg-soft")}
          data-cities-menu-button
        >
          <Menu className="h-4 w-4" strokeWidth={2.4} aria-hidden />
          {t("guest.search.cities.menu")}
        </button>
        {/* Menu stays put; only the cities scroll (MESITA-6743). */}
        <div ref={line} className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {all.map(({ c, country }) => {
          const on = activeId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => pick(c)}
              data-city={c.id}
              aria-current={on || undefined}
              className={cn(pill, "pr-4 pl-1.5", on ? "bg-[#141414] text-white" : "bg-card text-foreground hover:bg-soft")}
            >
              <CityIcon country={country} size={32} />
              {c.name}
            </button>
          );
        })}
        </div>
      </div>
      {open ? (
        <ul
          ref={list}
          role="menu"
          aria-label={t("guest.search.cities.title")}
          className="absolute top-full left-1 z-40 max-h-[min(440px,60vh)] w-[300px] overflow-y-auto rounded-[20px] bg-white p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.22)]"
          data-cities-menu
        >
          {/* A heading per continent (MESITA-6746, Pato: "the modal must
              separate by continents"). */}
          {CONTINENTS.map((continent) => (
            <li key={continent.id} role="none">
              <p className="text-muted-foreground px-2.5 pt-3 pb-1 text-[12px] font-bold tracking-[0.06em] uppercase">
                {t(continent.labelKey)}
              </p>
              <ul role="none">
                {continent.countries.flatMap((country) =>
                  country.cities.map((c) => {
                const on = activeId === c.id;
                return (
                  <li key={c.id} role="none">
                    <button
                      type="button"
                      role="menuitem"
                      aria-current={on || undefined}
                      onClick={() => {
                        pick(c);
                        setOpen(false);
                      }}
                      className={cn(
                        "hover:bg-muted focus-visible:bg-muted text-foreground flex h-12 w-full items-center gap-3 rounded-[10px] px-2.5 text-left transition outline-none",
                        on && "bg-soft",
                      )}
                    >
                      <CityIcon country={country} size={30} />
                      <span className={cn("min-w-0 flex-1 truncate text-[15px]", on ? "font-bold" : "font-medium")}>{c.name}</span>
                      <span className="text-muted-foreground shrink-0 text-[13px]">{t(country.labelKey)}</span>
                      {on ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
                    </button>
                  </li>
                );
                  }),
                )}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}


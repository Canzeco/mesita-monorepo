"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, MapPin, Menu, Search, X } from "lucide-react";

import { CONTINENTS, flagEmoji, type City, type Country } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// THE CITIES SHORTCUT, FROM md (MESITA-6504; the design's "Jump to a city"):
// on the map's top left (MESITA-6571, the Round 4 board R4Search), a
// 40px pink pill (#ff5c97, plum words, since MESITA-7442, white words and icons, MESITA-6613, like the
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
        "bg-ds-fill relative flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-black/10",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <span
        className="leading-none select-none"
        style={{ fontSize: Math.round(size * 1.45) }}
      >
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
    const key = (e: globalThis.KeyboardEvent) => {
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
    <div ref={rootRef} className="relative flex shrink-0" data-search-cities>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          "focus-visible:ring-primary inline-flex items-center",
          inHeader ? "h-10 rounded-full" : "rounded-ds-md h-12",
          "bg-ds-tint text-ds-ink hover:bg-ds-tint gap-2 border border-transparent px-4 text-[15px]/5 font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
        )}
      >
        <MapPin className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
        <span>{label}</span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 transition-transform",
            open && "rotate-180",
          )}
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
      <CitiesPanel
        cityId={cityId}
        onPick={onPick}
        wide
        onClose={onClose}
        className="w-[720px] p-6"
      />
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
    () =>
      CONTINENTS.find((k) =>
        k.countries.some((n) => n.cities.some((c) => c.id === cityId)),
      )?.id ?? CONTINENTS[0].id,
  );
  const continent =
    CONTINENTS.find((c) => c.id === continentId) ?? CONTINENTS[0];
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
      className={cn(
        "rounded-ds-xl bg-ds-paper shadow-ds-float relative flex max-h-full min-h-0 w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-4 p-4",
        className,
      )}
    >
      {onClose ? (
        <>
          <button
            type="button"
            aria-label={t("guest.search.cities.close")}
            onClick={onClose}
            className="bg-ds-fill text-ds-ink hover:bg-ds-fill-strong focus-visible:ring-ds-ink absolute top-4 right-4 flex size-9 items-center justify-center rounded-full transition outline-none focus-visible:ring-2"
          >
            <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
          </button>
          <div className="flex flex-col gap-1 pr-12">
            <h2 className="text-ds-ink text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
              {t("guest.search.cities.title")}
            </h2>
            <p className="text-ds-muted text-[15px]/5">
              {t("guest.search.cities.hint")}
            </p>
          </div>
        </>
      ) : null}
      <div
        role="tablist"
        className="flex shrink-0 [scrollbar-width:none] gap-2 overflow-x-auto [&::-webkit-scrollbar]:hidden"
      >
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
                "focus-visible:ring-ds-ink h-9 shrink-0 rounded-full px-4 text-[13px] font-bold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-offset-1",
                on
                  ? "bg-ds-ink text-ds-on-dark"
                  : "border-ds-border bg-ds-paper text-ds-ink hover:bg-ds-fill border",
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
          "[&::-webkit-scrollbar-thumb]:bg-ds-border [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent",
          wide ? "max-h-[min(70vh,640px)]" : "max-h-[min(60vh,460px)]",
        )}
        data-cities-list
      >
        {/* ONE GRID PER CONTINENT (MESITA-6705, Pato: "don't divide by
            countries"): the flag says the country. */}
        <ul
          role="list"
          className={cn("grid grid-cols-2 gap-x-1", wide && "sm:grid-cols-3")}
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
                    title={t(country.labelKey)}
                    className={cn(
                      "hover:bg-muted focus-visible:ring-primary text-foreground rounded-ds-sm flex h-12 w-full items-center gap-3 px-2 text-left text-[15px] transition outline-none focus-visible:ring-2",
                      on ? "font-bold" : "font-medium",
                    )}
                  >
                    <CityFlag countryId={country.id} />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {on ? (
                      <Check
                        className="h-4 w-4 shrink-0"
                        strokeWidth={2.5}
                        aria-hidden
                      />
                    ) : null}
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

/** Lower case, accents gone: "México" finds "mexico" (MESITA-7380). */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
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
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const all = CONTINENTS.flatMap((continent) =>
    continent.countries.flatMap((country) =>
      country.cities.map((c) => ({ c, country })),
    ),
  );
  // THE MENU, CLEANER (MESITA-7380, Pato: "fix menu cities selection … that
  // feels like shit"): a find field on top that filters by city or country,
  // continents as headings that stay pinned while their cities scroll under
  // them, the country on a second line under the city so nothing crowds, a
  // thin scrollbar, and the arrow keys and Enter work from the field.
  const q = fold(query.trim());
  const groups = CONTINENTS.map((continent) => ({
    continent,
    rows: continent.countries.flatMap((country) =>
      country.cities
        .filter(
          (c) =>
            !q ||
            fold(c.name).includes(q) ||
            fold(t(country.labelKey)).includes(q),
        )
        .map((c) => ({ c, country })),
    ),
  })).filter((g) => g.rows.length > 0);
  const shown = groups.flatMap((g) => g.rows);
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", down);
    // Opened on the city the map is in, the field ready to type.
    list.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "center" });
    field.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("pointerdown", down);
  }, [open]);
  // The highlighted row stays in view as the arrows move it.
  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector(`[data-row="${cursor}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, open]);
  // The line centres its city: the page's opening one at once (a stored one
  // arrives a moment late), then each pick, sliding (MESITA-7174, Pato: "when
  // i select a city, automatically center that horizontally"). Moving the map
  // never scrolls it.
  const picked = useRef(false);
  const centre = (id: string, behavior: ScrollBehavior) => {
    const el = line.current;
    const on = el?.querySelector<HTMLElement>(`[data-city="${id}"]`);
    if (el && on)
      el.scrollTo({
        left:
          on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2,
        behavior,
      });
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
    centre(
      c.id,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    );
    onPick(c);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && shown[cursor]) {
      e.preventDefault();
      pick(shown[cursor].c);
      close();
    }
  };
  const pill =
    "border border-black/10 shadow-ds-card inline-flex h-11 shrink-0 items-center gap-2 rounded-full text-[15px] font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]";
  return (
    <div ref={box} className="relative min-w-0" data-search-city-chips>
      <div className="flex min-w-0 items-center gap-2 py-2 pl-1">
        <button
          type="button"
          onClick={() => {
            if (open) return close();
            setCursor(
              Math.max(
                0,
                all.findIndex(({ c }) => c.id === activeId),
              ),
            );
            setOpen(true);
          }}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            pill,
            "px-4",
            open
              ? "bg-ds-ink text-ds-on-dark"
              : "bg-card text-foreground hover:bg-soft",
          )}
          data-cities-menu-button
        >
          {open ? (
            <X className="h-4 w-4" strokeWidth={2.4} aria-hidden />
          ) : (
            <Menu className="h-4 w-4" strokeWidth={2.4} aria-hidden />
          )}
          {t("guest.search.cities.menu")}
        </button>
        {/* Menu stays put; only the cities scroll (MESITA-6743). Its edges
            fade, so a pill slides out of sight instead of being cut flush
            against Menu (MESITA-7380). */}
        <div
          ref={line}
          className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-2 overflow-x-auto [mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-14px),transparent)] px-3 py-1 [&::-webkit-scrollbar]:hidden"
        >
          {all.map(({ c, country }) => {
            const on = activeId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => pick(c)}
                data-city={c.id}
                aria-current={on || undefined}
                className={cn(
                  pill,
                  "pr-4 pl-2",
                  on
                    ? "bg-ds-ink text-ds-on-dark"
                    : "bg-card text-foreground hover:bg-soft",
                )}
              >
                <CityIcon country={country} size={32} />
                {c.name}
              </button>
            );
          })}
        </div>
      </div>
      {open ? (
        <div
          className="rounded-ds-xl bg-ds-paper shadow-ds-float absolute top-full left-1 z-40 mt-1 flex max-h-[min(520px,65vh)] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden"
          data-cities-menu
        >
          <div className="shrink-0 border-b border-black/[0.06] p-2">
            <label className="bg-soft rounded-ds-md flex h-11 items-center gap-3 px-4">
              <Search
                className="text-muted-foreground h-4 w-4 shrink-0"
                strokeWidth={2.4}
                aria-hidden
              />
              <input
                ref={field}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCursor(0);
                }}
                onKeyDown={keys}
                placeholder={t("guest.search.cities.find")}
                aria-label={t("guest.search.cities.find")}
                aria-controls="cities-menu-list"
                aria-activedescendant={
                  shown[cursor]
                    ? `cities-menu-${shown[cursor].c.id}`
                    : undefined
                }
                className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none"
              />
            </label>
          </div>
          <div
            ref={list}
            id="cities-menu-list"
            role="listbox"
            aria-label={t("guest.search.cities.title")}
            className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:var(--ds-border)_transparent] overflow-y-auto overscroll-contain px-2 pb-2"
          >
            {groups.length === 0 ? (
              <p className="text-muted-foreground px-3 py-8 text-center text-[15px]">
                {t("guest.search.cities.none")}
              </p>
            ) : null}
            {/* A heading per continent (MESITA-6746, Pato: "the modal must
                separate by continents"), pinned while its cities pass. */}
            {groups.map(({ continent, rows }) => (
              <div
                key={continent.id}
                role="group"
                aria-label={t(continent.labelKey)}
              >
                <p className="text-muted-foreground bg-ds-paper sticky top-0 z-10 px-3 pt-3 pb-2 text-[12px] font-bold tracking-[0.08em] uppercase">
                  {t(continent.labelKey)}
                </p>
                {rows.map(({ c, country }) => {
                  const at = shown.findIndex((r) => r.c.id === c.id);
                  const on = activeId === c.id;
                  const lit = cursor === at;
                  return (
                    <button
                      key={c.id}
                      id={`cities-menu-${c.id}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={on}
                      aria-current={on || undefined}
                      data-row={at}
                      onPointerMove={() => setCursor(at)}
                      onClick={() => {
                        pick(c);
                        close();
                      }}
                      className={cn(
                        "text-foreground rounded-ds-md flex w-full items-center gap-3 px-3 py-2 text-left transition-colors outline-none",
                        lit && "bg-soft",
                      )}
                    >
                      <CityIcon country={country} size={34} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span
                          className={cn(
                            "truncate text-[15px] leading-5",
                            on ? "font-bold" : "font-semibold",
                          )}
                        >
                          {c.name}
                        </span>
                        <span className="text-muted-foreground truncate text-[13px] leading-[18px]">
                          {t(country.labelKey)}
                        </span>
                      </span>
                      {on ? (
                        <span className="bg-ds-ink text-ds-on-dark flex size-6 shrink-0 items-center justify-center rounded-full">
                          <Check
                            className="h-3.5 w-3.5"
                            strokeWidth={3}
                            aria-hidden
                          />
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

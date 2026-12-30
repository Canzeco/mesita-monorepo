"use client";

// The city line under the search field from md (MESITA-6739): the pills and the
// Menu that lists every city. The map's own shortcut is SearchCities.tsx.

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Check, Menu, Search, X } from "lucide-react";
import { type City, CONTINENTS, type Country, flagEmoji } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { isPlainClick } from "./plain-click";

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
  order,
  hrefOf,
  onPick,
}: {
  /** The city the map is in, or null when the guest has moved away. */
  activeId: string | null;
  /** The line's order, cities with places first (MESITA-8167); null = the
   *  list's own. Menu keeps its continents. */
  order: readonly string[] | null;
  /** A city's page: every city here is a real link a search engine follows. */
  hrefOf: (city: City) => string;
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
  const pills = order
    ? order.flatMap((id) => all.filter(({ c }) => c.id === id))
    : all;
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
      ?.querySelector('[aria-current="page"]')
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
          {pills.map(({ c, country }) => {
            const on = activeId === c.id;
            return (
              <a
                key={c.id}
                href={hrefOf(c)}
                onClick={(e) => {
                  if (!isPlainClick(e)) return;
                  e.preventDefault();
                  pick(c);
                }}
                data-city={c.id}
                aria-current={on ? "page" : undefined}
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
              </a>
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
                    <a
                      key={c.id}
                      id={`cities-menu-${c.id}`}
                      href={hrefOf(c)}
                      role="option"
                      tabIndex={-1}
                      aria-selected={on}
                      aria-current={on ? "page" : undefined}
                      data-row={at}
                      onPointerMove={() => setCursor(at)}
                      onClick={(e) => {
                        if (!isPlainClick(e)) return;
                        e.preventDefault();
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
                    </a>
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

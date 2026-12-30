"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, MapPin, X } from "lucide-react";
import { type City, CONTINENTS, flagEmoji } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { isPlainClick } from "./plain-click";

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
  hrefOf,
  onPick,
}: {
  /** The city the map was last sent to, while it is still there. */
  city: City | null;
  /** What the box reads: the city the map is on, else "Cities". */
  label: string;
  /** A city's page: each city is a real link (MESITA-8167). */
  hrefOf: (city: City) => string;
  onPick: (city: City) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // A press outside or Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const target = e.target as Element;
      // The pop-up is drawn on the page itself, and closes on its own scrim.
      if (target.closest?.("[data-cities-modal]")) return;
      if (!rootRef.current?.contains(target)) setOpen(false);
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
          "h-[50px] max-w-[40vw] rounded-full",
          "bg-ds-tint text-ds-ink hover:bg-ds-tint gap-2 border border-transparent px-4 text-[15px]/5 font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
        )}
      >
        <MapPin className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
        <span className="truncate">{label}</span>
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
          hrefOf={hrefOf}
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
  hrefOf,
  onPick,
  onClose,
}: {
  cityId: string | null;
  hrefOf: (city: City) => string;
  onPick: (city: City) => void;
  onClose: () => void;
}) {
  // On the page's body: inside the list's panel it would sit under the header.
  return createPortal(
    <div
      className="guest-web fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(23,23,23,0.55)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-[6px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-cities-modal
    >
      <CitiesPanel
        cityId={cityId}
        hrefOf={hrefOf}
        onPick={onPick}
        wide
        onClose={onClose}
        className="w-[720px] p-6"
      />
    </div>,
    document.body,
  );
}

/** THE CITIES LIST (MESITA-6562), one panel for Search's Cities pill and
 *  Home's city box (MESITA-6564): a tab per continent, each country a small
 *  heading in its colour over its cities (MESITA-6705: one grid, each city
 *  wearing its country's flag). */
function CitiesPanel({
  cityId,
  hrefOf,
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
  hrefOf: (city: City) => string;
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
      aria-modal={wide || undefined}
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
                  <a
                    href={hrefOf(c)}
                    aria-current={on ? "page" : undefined}
                    onClick={(e) => {
                      if (!isPlainClick(e)) return;
                      e.preventDefault();
                      onPick(c);
                    }}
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
                  </a>
                </li>
              );
            }),
          )}
        </ul>
      </div>
    </section>
  );
}

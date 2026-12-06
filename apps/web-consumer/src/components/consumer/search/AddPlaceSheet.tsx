"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, MapPin } from "lucide-react";
import { MesitaMark } from "@/components/brand/MesitaMark";

import { EmptyState, Spinner } from "@/components/shared";
import { apiSuggestPlacesWithIdle, type PlacePrediction } from "@/lib/api/place-search";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import i18n from "@/i18n/config";
import { useT } from "@/i18n/useT";

import { BAR } from "./header-classes";
import { SearchBar } from "./SearchBar";
import { predictionOnMesita } from "./search-pins";
import { DEFAULT_IDLE_MS, newSessionToken } from "./search-utils";

// ADD A PLACE (Pato, MESITA-2902: "open a new modal and write a searchbar of
// the place to add, and actually show the results … and click the create new
// profile"). The carousel's Add card opens this sheet — Home's location
// picker pattern (LocalSheet): a focused field and Google's names (`deep`:
// Autocomplete + Text Search, MESITA-2896). A tap on a row is the whole
// action (MESITA-5203): a place not on Mesita opens the Generate dialog,
// which confirms (and charges, MESITA-5180), calls
// consumer-place-create (get-or-create, MESITA-2298) and opens the
// profile; a place Mesita already holds opens. Areas (Locations) are not
// places, so they never list here.

const MIN_QUERY = 2;

export function AddPlaceSheet({
  origin,
  onPick,
  price = null,
  initialQuery = "",
}: {
  /** Biases Google to where the guest is looking (the map's camera). */
  origin: { lat: number; lng: number };
  /** Create (Google-only row) or open (Mesita row). */
  onPick: (prediction: PlacePrediction) => void;
  /** What adding a new place costs ("US$1", MESITA-5180), or null while
   *  adding is free: then every row reads Generate, as before. */
  price?: string | null;
  /** What the guest typed in Search before tapping Add (MESITA-5258). */
  initialQuery?: string;
}) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<PlacePrediction[]>([]);
  // A prefilled query searches at once: it never reads "no match" first.
  const [searching, setSearching] = useState(
    () => initialQuery.trim().length >= MIN_QUERY,
  );
  const [error, setError] = useState<string | null>(null);
  const tokenRef = useRef(newSessionToken());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const originRef = useRef(origin);
  // Word's idle wait, refreshed from every answer (as the Search bar does).
  const idleMsRef = useRef(DEFAULT_IDLE_MS);
  useEffect(() => {
    originRef.current = origin;
  }, [origin]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, []);

  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < MIN_QUERY) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const { predictions: rows, idleSec } = await apiSuggestPlacesWithIdle(
          supabase,
          trimmed,
          tokenRef.current,
          originRef.current,
          "deep",
        );
        if (cancelled) return;
        if (idleSec !== null) idleMsRef.current = Math.round(idleSec * 1000);
        setResults(rows.filter((r) => r.kind !== "location"));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setResults([]);
        setError(errMsg(err, i18n.t("search.add.googleFailed")));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, idleMsRef.current);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [supabase, trimmed]);

  const change = (next: string) => {
    setQuery(next);
    if (next.trim().length < MIN_QUERY) {
      // A cleared query ends Google's billing session; the next one is new.
      tokenRef.current = newSessionToken();
      setResults([]);
      setSearching(false);
      setError(null);
    } else if (next.trim() !== trimmed) {
      setSearching(true);
    }
  };

  // A pick never goes Back: the Generate dialog floats over this page and a
  // place opens on top of it.
  const pick = (row: PlacePrediction) => {
    // A new Google billing session for the next search.
    tokenRef.current = newSessionToken();
    onPick(row);
  };

  const typing = trimmed.length >= MIN_QUERY;

  // CLEANER (Pato, 2026-11-29, MESITA-5203: "that looks like sad shit"):
  // the header already says Add a place, so no second title; Screen pads
  // the body, so no second inset; the field is Pay's grey 48px pill.
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-search-add-sheet>
      <div className={cn(BAR, "h-12 w-full")}>
        <SearchBar
          query={query}
          showClear={query.length > 0}
          onQueryChange={change}
          onClear={() => change("")}
          placeholder="Search a restaurant, café, bar…"
          label="Search a place to add"
          inputRef={inputRef}
        />
      </div>

      {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mt-3")}>{error}</p> : null}

      {typing ? (
        <ul
          role="list"
          aria-label="Places on Google"
          aria-busy={searching}
          className="divide-border mt-2 divide-y"
          data-search-add-results
        >
          {results.map((row) => {
            const onMesita = predictionOnMesita(row);
            return (
              <li key={row.mesitaId ?? row.placeId}>
                <AddPlaceRow
                  row={row}
                  onMesita={onMesita}
                  price={price}
                  onClick={() => pick(row)}
                />
              </li>
            );
          })}
          {results.length === 0 ? (
            <li className="text-muted-foreground flex items-center gap-2 py-3 text-sm">
              {searching ? (
                <>
                  <Spinner size="sm" label={t("search.add.searchingGoogle")} />
                  {t("search.add.searchingGoogleNow")}
                </>
              ) : error ? null : (
                t("search.add.noGoogleMatch")
              )}
            </li>
          ) : null}
        </ul>
      ) : (
        <EmptyState
          icon={MapPin}
          title={t("search.add.findTitle")}
          description={
            price
              ? t("search.add.findLinePrice", { price })
              : t("search.add.findLine")
          }
        />
      )}
    </div>
  );
}

// ONE TAP A ROW (Pato, MESITA-5203: "just by clicking the place is enough.
// not the buttons"): the whole row is the button. A place Mesita holds opens
// (black pin); a Google-only one opens the add confirm (red pin), its price
// in quiet text instead of the old "Add · US$1" pill.
function AddPlaceRow({
  row,
  onMesita,
  price,
  onClick,
}: {
  row: PlacePrediction;
  onMesita: boolean;
  price: string | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={
        onMesita
          ? `Open ${row.mainText}, already on Mesita`
          : `Add ${row.mainText} to Mesita${price ? ` for ${price}` : ""}`
      }
      className="hover:bg-muted/60 active:bg-muted -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left transition"
      data-search-add-row={onMesita ? "open" : "add"}
    >
      {/* ALREADY ON MESITA, AT A GLANCE (Pato, 2026-11-30, MESITA-5270: "it
          must be clearer when a place its already on mesita"): the Mesita
          mark on a black circle instead of the pin, and a black On Mesita
          pill where a new place shows its price. */}
      {onMesita ? (
        <span aria-hidden className="bg-foreground text-paper flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
          <MesitaMark className="h-4 w-4" />
        </span>
      ) : (
        <MapPin className="text-fact-closed h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        <span className="text-foreground block truncate text-sm font-semibold">
          {row.mainText}
        </span>
        {row.secondaryText ? (
          <span className="text-muted-foreground block truncate text-xs">
            {row.secondaryText}
          </span>
        ) : null}
      </span>
      {onMesita ? (
        <span className="bg-foreground text-paper shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold" data-on-mesita>
          On Mesita
        </span>
      ) : null}
      {!onMesita && price ? (
        <span className="text-muted-foreground shrink-0 text-xs font-semibold">
          {price}
        </span>
      ) : null}
      <ChevronRight
        className="text-muted-foreground h-4 w-4 shrink-0"
        strokeWidth={2}
        aria-hidden
      />
    </button>
  );
}

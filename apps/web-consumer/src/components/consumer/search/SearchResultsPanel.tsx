"use client";

// Live text-search results over the map: one merged lane (max 10), no
// source section labels. Each row is a SearchResultRow (MESITA-2931): a
// mark, the name over its address, and for a Place one button — Add when
// Google holds it alone, Open when Mesita does.
// The MARK still tells the two entities apart (MESITA-1404): a Place wears
// the pin, a Location (a city, a region) the map and no button. Tapping a
// row's body anchors the map (MESITA-1405); the button opens or creates.

import { Map as MapIcon, LogIn, MapPin, RotateCw, SearchX } from "lucide-react";
import { premierLabel } from "@mesita/place-profile";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Spinner } from "@/components/shared";
import type { PlacePrediction } from "@/lib/api/place-search";
import { AddPlaceBar } from "@/components/consumer/home/HomeAddPlaceRow";
import { SearchResultRow } from "./SearchResultRow";
import {
  locationTypeLabel,
  predictionOnMesita,
  predictionPinTone,
} from "./search-pins";

export function SearchResultsPanel({
  query,
  searching,
  searchError,
  predictions,
  onPick,
  onAction,
  onClearSearch,
  onRetry,
  onSignIn,
  onAddPlace,
  pendingId = null,
}: {
  query: string;
  searching: boolean;
  searchError: string | null;
  predictions: PlacePrediction[];
  /** The row body: anchor the map (MESITA-1405). */
  onPick: (prediction: PlacePrediction) => void;
  /** The row button: open the profile, or create it first (MESITA-2931). */
  onAction: (prediction: PlacePrediction) => void;
  /** Dismiss the query and hand the map back its catalog rail. */
  onClearSearch?: () => void;
  /** Re-run the same query after a failure. */
  onRetry?: () => void;
  /** Set for a signed-out visitor, whose name search never leaves (the
   *  anonymous gate): the panel asks them to sign in instead of "no match". */
  onSignIn?: () => void;
  /** The black Add a place bar, always the last row once a search settles
   *  (MESITA-5258); it carries the typed text into Add. */
  onAddPlace?: () => void;
  /** The Location pick still resolving: its row reads busy and takes no
   *  second tap. */
  pendingId?: string | null;
}) {
  const t = useT();
  const settled = !searching && query.trim().length >= 2;

  // THE DEAD "keep typing" BRANCH IS GONE. This panel only mounts while the
  // map is querying (2+ characters, or a search in flight), so a below-minimum
  // prompt could never render — it was left over from the full-page list mode,
  // where the panel was always on screen.
  //
  // EVERY TERMINAL STATE OFFERS A WAY OUT, which the list mode did not have to:
  // there, a dead end still left you on a browsable page. Here the panel is
  // covering the bottom of a map, so an empty or failed search that just sits
  // there is a lid with nothing under it.
  return (
    <div className="flex min-h-0 flex-col overflow-hidden">
      <div className="scrollbar-thin-dark min-h-0 overflow-y-auto p-3">
        {searching && predictions.length === 0 && (
          <div className="text-muted-foreground flex items-center justify-center gap-2 py-4 text-xs">
            <Spinner size="sm" label="Searching" />
            Searching…
          </div>
        )}

        {searchError && (
          <div className="flex flex-col items-center gap-2 py-1">
            <p role="alert" className={cn(ERROR_BOX_CLASS, "w-full rounded-xl")}>
              {searchError}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="text-foreground border-border hover:bg-muted/60 inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden />
                Try again
              </button>
            )}
          </div>
        )}

        {settled && !searchError && predictions.length === 0 && onSignIn && (
          <div className="flex flex-col items-center justify-center py-4 text-center">
            <span className="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
              <LogIn className="h-4 w-4" />
            </span>
            <p className="mt-2.5 text-sm font-semibold">
              {t("search.results.signInTitle")}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              {t("search.results.signInLine")}
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="text-foreground border-border hover:bg-muted/60 mt-3 inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
            >
              Sign in
            </button>
          </div>
        )}

        {settled && !searchError && predictions.length === 0 && !onSignIn && (
          <div className="flex flex-col items-center justify-center py-4 text-center">
            <span className="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-2xl">
              <SearchX className="h-4 w-4" />
            </span>
            <p className="mt-2.5 text-sm font-semibold">{t("search.results.noMatches")}</p>
            {/* Names the map, because the map is the thing this panel is
                sitting on and the guest can already see it behind us. */}
            <p className="text-muted-foreground mt-1 text-xs">
              {t("search.results.tryFullName")}
            </p>
            {onClearSearch && (
              <button
                type="button"
                onClick={onClearSearch}
                className="text-foreground border-border hover:bg-muted/60 mt-3 inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
              >
                Clear search
              </button>
            )}
          </div>
        )}

        {predictions.length > 0 && (
          <div className="divide-border divide-y">
            {predictions.map((p) => (
              <SuggestionLine
                key={p.mesitaId ?? p.placeId}
                prediction={p}
                onPick={onPick}
                onAction={onAction}
                pending={pendingId !== null && p.placeId === pendingId}
              />
            ))}
          </div>
        )}

        {/* ADD A PLACE, ALWAYS LAST (Pato, 2026-11-30, MESITA-5258: "the
            result of the bottom must always be a black box add to mesita"):
            under the results and under No matches; never while the first
            answer loads, on an error, or for a signed-out visitor. */}
        {onAddPlace && !searchError && !onSignIn && (predictions.length > 0 || settled) ? (
          <AddPlaceBar onAdd={onAddPlace} className="mt-3" />
        ) : null}
      </div>
    </div>
  );
}

function SuggestionLine({
  prediction,
  onPick,
  onAction,
  pending,
}: {
  prediction: PlacePrediction;
  onPick: (prediction: PlacePrediction) => void;
  onAction: (prediction: PlacePrediction) => void;
  pending: boolean;
}) {
  const t = useT();
  const spoken = `${prediction.mainText}${
    prediction.secondaryText ? `, ${prediction.secondaryText}` : ""
  }`;

  // Branch on `kind` BEFORE tone is ever computed: predictionPinTone answers
  // "is this a Premier place", and a Location has no profile to answer
  // for. The accessible label names the ENTITY ("City"), never the absence
  // of a profile.
  // Told apart at a glance (Pato, 2026-11-22, MESITA-4681): a place wears a
  // red pin, a Location a blue map.
  if (prediction.kind === "location") {
    return (
      <SearchResultRow
        mark={
          <MapIcon
            aria-hidden
            className="text-fact-distance h-5 w-5"
            strokeWidth={2.25}
          />
        }
        title={prediction.mainText}
        subtitle={prediction.secondaryText}
        onRowClick={() => onPick(prediction)}
        rowLabel={`${spoken}, ${locationTypeLabel(prediction.locationType)}`}
        pending={pending}
      />
    );
  }

  const tone = predictionPinTone(prediction);
  const onMesita = predictionOnMesita(prediction);
  // Three spoken answers over the three tones: a Mesita place that is not
  // Premier has a profile, so it is not "No profile".
  // The word Enriched never reaches a guest (MESITA-2298).
  const toneLabel =
    tone === "premier"
      ? (premierLabel(prediction.boost_tier ?? prediction.card?.boost_tier) ??
        "Mesita Premier")
      : onMesita
        ? t("search.results.basicProfile")
        : t("search.results.noProfile");

  return (
    <SearchResultRow
      mark={
        <MapPin
          aria-hidden
          className="text-fact-closed h-5 w-5"
          strokeWidth={2.25}
        />
      }
      title={prediction.mainText}
      subtitle={prediction.secondaryText}
      onRowClick={() => onPick(prediction)}
      rowLabel={`${spoken}, ${toneLabel}`}
      action={{ onMesita, onClick: () => onAction(prediction) }}
    />
  );
}

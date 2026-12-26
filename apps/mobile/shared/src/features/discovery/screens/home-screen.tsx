import { useState } from "react";

import { RemoveSaved } from "@/components/remove-saved";
import { openAddPlace, useCreatedPlaceIds, type CreatedPlaceIds } from "@/features/place";
import { trackEvent } from "@/lib/track";

import { cityOf, cityRadiusKm } from "../cities";
import {
  CITY_BAR,
  POINT_BAR,
  pointLens,
  SPLIT_POINT_BAR,
  cityQuestionOf,
  homeChips,
  questionKey,
  questionOf,
} from "../families";
import { useActiveLocation } from "../location-context";
import { useSharePlace } from "../share-place";
import { type CatalogPlace } from "../model";
import {
  useCatalog,
  useSaved,
  useToggleSaved,
} from "../queries";

import { HomeView, type HomeState, type Nav } from "./home-view";

export function HomeScreen(nav: Nav) {
  const { location, lens, selectLens, rankLens, chip, selectChip } =
    useActiveLocation();
  const onSocial = lens === "social";
  // A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): with a city
  // picked, Home ranks the city's circle with the Map and City lanes, from
  // the city's centre, and the bar reads Places · Social (MESITA-6945). Current location ranks as before: the
  // lens times the family (MESITA-5176). Social asks nothing.
  const city = cityOf(location);
  const question = city ? cityQuestionOf(cityRadiusKm(city), chip) : questionOf(pointLens(rankLens), chip);
  const from = city && location ? { ...location, lat: city.lat, lng: city.lng } : (location ?? null);
  const catalog = useCatalog(from, question, !onSocial);
  const made = useCreatedPlaceIds();
  const saved = useSaved();
  const toggle = useToggleSaved();
  const [drop, setDrop] = useState<CatalogPlace | null>(null);
  const share = useSharePlace();

  const state = (): HomeState => {
    if (location === undefined) return { kind: "loading" };
    if (location === null) return { kind: "no-location" };
    if (onSocial) return { kind: "social" };
    // A Google card the guest added since is its Mesita card, where it stood.
    const places = withCreated(catalog.places, made);
    if (places.length > 0) return { kind: "places", places };
    if (catalog.fetchStatus === "paused") return { kind: "error", offline: true };
    if (catalog.isError) return { kind: "error", offline: false };
    if (catalog.isPending) return { kind: "loading" };
    return { kind: "empty" };
  };

  const savedIds = saved.data?.ids;
  const isSaved = (id: string) => savedIds?.includes(id) ?? false;

  return (
    <>
      <RemoveSaved
        name={drop?.name ?? null}
        onCancel={() => setDrop(null)}
        onConfirm={() => {
          if (drop) toggle.mutate({ place: drop, on: false });
          setDrop(null);
        }}
      />
      <HomeView
        {...nav}
        state={state()}
        location={location ?? null}
        chips={homeChips()}
        chip={chip}
        onChip={(key) => {
          // Measured (home_mode_view): a family asked.
          if (key !== chip || onSocial) trackEvent("home_mode_view", { mode: homeChips().find((c) => c.key === key)?.label ?? key });
          selectChip(key);
        }}
        segments={city ? CITY_BAR : POINT_BAR}
        lens={(city || !SPLIT_POINT_BAR) && !onSocial ? "places" : lens}
        onLens={(next) => {
          trackEvent("home_mode_view", { mode: [...CITY_BAR, ...POINT_BAR].find((l) => l.key === next)?.label ?? next });
          // Places is a city's list: it remembers no lens, so a later point
          // opens on Nearby (MESITA-6945).
          selectLens(next === "places" ? "nearby" : next);
        }}
        listKey={questionKey(question)}
        isSaved={isSaved}
        rank={catalog.rank}
        showScores={catalog.rank?.showScores === true}
        more={catalog.hasNextPage === true}
        loadingMore={catalog.isFetchingNextPage}
        moreFailed={catalog.isFetchNextPageError}
        onMore={() => void catalog.fetchNextPage()}
        onSave={(place, at) => {
          if (isSaved(place.id)) return setDrop(place);
          toggle.mutate({ place, on: true });
          trackEvent("home_card_save", { mode: "places", place_id: place.id, ...tileFacts(place, at) });
        }}
        onOpenCard={(place, at) => trackEvent("home_card_open", { mode: "places", place_id: place.id, ...tileFacts(place, at) })}
        onShare={(place) => void share(place)}
        onGenerate={(place) =>
          place.googleId
            ? openAddPlace({
                gid: place.googleId,
                name: place.name,
                address: null,
              })
            : undefined
        }
        refreshing={catalog.reloading}
        // A pull is a reload (MESITA-5170): a new seed and new places first.
        onRefresh={() => void catalog.reload()}
        // The error state's Try again is not a reload: same seed, same order.
        onRetry={() => void catalog.refetch()}
        refreshFailed={catalog.reloadFailed}
        generation={catalog.generation}
        onEnd={() => {
          // A failed next page waits for its Try again, never a scroll.
          if (catalog.hasNextPage && !catalog.isFetching && !catalog.isFetchNextPageError)
            void catalog.fetchNextPage();
        }}
      />
    </>
  );
}

/** A card's facts for the Home events. */
function tileFacts(place: CatalogPlace, rank: number) {
  return { source: place.googleOnly ? "google" : "mesita", rank, final: place.area?.final ?? null };
}

/** Each Google card Mesita has since created is its Mesita place, where it
 *  stood: the list keeps its order and facts;
 *  a place already in the list is never drawn twice. */
function withCreated(places: CatalogPlace[], made: CreatedPlaceIds): CatalogPlace[] {
  if (made.size === 0) return places;
  let swapped = false;
  const next = places.map((place) => {
    const id = place.googleOnly && place.googleId ? made.get(place.googleId) : undefined;
    if (!id) return place;
    swapped = true;
    return { ...place, id, googleOnly: false };
  });
  if (!swapped) return places;
  const seen = new Set<string>();
  return next.filter((place) => {
    if (seen.has(place.id)) return false;
    seen.add(place.id);
    return true;
  });
}

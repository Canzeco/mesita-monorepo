"use client";

import { Heart } from "lucide-react";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { RemoveSavedDialog } from "@/components/consumer/RemoveSavedDialog";
import {
  SAVED_LABEL,
  savedPlaceList,
} from "@/components/consumer/home/CatalogRails";
import { RowFallback } from "@/components/consumer/home/DiscoverFallback";
import { PlaceRowCard } from "@/components/consumer/home/PlaceRowCard";
import { ROW_LIST } from "@/components/consumer/home/place-grid-classes";
import { EmptyState } from "@/components/shared";
import type { Place } from "@/lib/api/places";
import { withUserDistance } from "@/lib/place-distance";
import { readSavedPlacePreviews, useSavedPlaces } from "@/lib/saved-places";
import { useCardSaveShare } from "@/lib/use-card-save-share";
import { useLiveReservations } from "@/lib/use-live-reservations";
import { useOpenGooglePlace } from "@/lib/use-open-google-place";
import { useUserLocation } from "@/lib/use-user-location";
import { useT } from "@/i18n/useT";

/**
 * ME › SAVED, ITS OWN PAGE (Pato, 2026-12-01, MESITA-5373: "when i click
 * saved, saved must has its own page"). The same list as Home's Saved row
 * (MESITA-3718): the local hearts, newest first, as Home's cards, with no
 * rank, no ad and no score label. Removing asks first (MESITA-4676).
 */
export function SavedPage() {
  const { savedIds, hydrated } = useSavedPlaces();
  const cards = useCardSaveShare();
  const tables = useLiveReservations();
  const coords = useUserLocation();
  const openGooglePlace = useOpenGooglePlace();
  // Home's Saved row says the same (MESITA-5818), so one sentence serves both.
  const t = useT();

  const saved = hydrated
    ? savedPlaceList(savedIds, readSavedPlacePreviews<Place>())
    : [];

  return (
    <MeScreen title={SAVED_LABEL}>
      <RemoveSavedDialog
        name={cards.pendingRemove?.name ?? null}
        onConfirm={cards.confirmRemove}
        onCancel={cards.cancelRemove}
      />
      {!hydrated ? (
        <RowFallback />
      ) : saved.length === 0 ? (
        <EmptyState
          icon={Heart}
          title={t("home.catalog.savedEmptyTitle")}
          description={t("home.catalog.savedEmptyLine")}
        />
      ) : (
        <ul role="list" aria-label={SAVED_LABEL} className={ROW_LIST}>
          {saved.map((place, i) => (
            <PlaceRowCard
              key={place.id}
              place={withUserDistance(place, coords)}
              showScores={false}
              saved={cards.isSaved(place)}
              table={tables.get(place.id) ?? null}
              onToggle={() => cards.toggle(place, i + 1)}
              onShare={() => cards.share(place)}
              onOpenGoogle={() => openGooglePlace(place)}
            />
          ))}
        </ul>
      )}
    </MeScreen>
  );
}

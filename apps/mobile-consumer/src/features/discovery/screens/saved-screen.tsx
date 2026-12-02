import { FlashList } from "@shopify/flash-list";
import { useState } from "react";
import { RefreshControl, Share, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { colors, radius, space } from "@/theme";

import { PlaceCard } from "../components/place-card";
import { shareUrl, type CatalogPlace } from "../model";
import { useRecordShare, useSaved, useShareCode, useToggleSaved } from "../queries";

// ME › SAVED, ITS OWN PAGE (the web's /me/saved, SavedPage, MESITA-5373;
// mobile MESITA-5431). The same list Home's Saved filter drew: the hearts,
// newest first, as Home's cards, with no rank, no ad and no score. Removing
// asks first (MESITA-4676).

type Nav = {
  onOpenPlace: (id: string) => void;
  onReserve: (id: string) => void;
  onOffers: (id: string) => void;
};

export function SavedScreen({ nav }: { nav: Nav }) {
  const saved = useSaved();
  const toggle = useToggleSaved();
  const recordShare = useRecordShare();
  const shareCode = useShareCode();
  const [drop, setDrop] = useState<CatalogPlace | null>(null);

  const share = async (place: CatalogPlace) => {
    const done = await Share.share({ message: `${place.name}\n${shareUrl(place, shareCode)}` }).catch(() => null);
    if (done?.action === Share.sharedAction) recordShare.mutate(place.id);
  };

  let body;
  if (saved.isError && !saved.data) {
    body = <ErrorState title="Couldn't load your saved places" message="Check your connection and try again." onRetry={() => void saved.refetch()} />;
  } else if (!saved.data) {
    body = (
      <View style={styles.bones}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={styles.bone} />
        ))}
      </View>
    );
  } else if (saved.data.places.length === 0) {
    body = <EmptyState icon="heart" title="Nothing saved yet" message="Tap the heart on a place and it lands here." />;
  } else {
    body = (
      <FlashList
        data={saved.data.places}
        keyExtractor={(place) => place.id}
        refreshControl={<RefreshControl refreshing={saved.isRefetching} onRefresh={() => void saved.refetch()} />}
        renderItem={({ item }) => (
          <PlaceCard
            place={item}
            saved
            showScores={false}
            onOpen={() => nav.onOpenPlace(item.id)}
            onReserve={() => nav.onReserve(item.id)}
            onPrepay={() => nav.onOffers(item.id)}
            onSave={() => setDrop(item)}
            onShare={() => void share(item)}
          />
        )}
      />
    );
  }

  return (
    <View style={styles.page}>
      <RemoveSaved
        name={drop?.name ?? null}
        onCancel={() => setDrop(null)}
        onConfirm={() => {
          if (drop) toggle.mutate({ place: drop, on: false });
          setDrop(null);
        }}
      />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  bones: { padding: space.lg, gap: space.md },
  bone: { height: 120, borderRadius: radius.xl },
});

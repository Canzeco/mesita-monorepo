import { FlashList } from "@shopify/flash-list";
import { useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { colors, radius, space } from "@/theme";

import { GenerateSheet, type GenerateTarget } from "../components/generate-sheet";
import { Gap, listPadding } from "../components/list-gap";
import { PlaceCard, type CardTable } from "../components/place-card";
import type { CatalogPlace } from "../model";
import { useSaved, useToggleSaved } from "../queries";
import { useSharePlace } from "../share-place";
import { useT } from "@/lib/i18n/useT";

// ME › SAVED, ITS OWN PAGE (the web's /me/saved, SavedPage, MESITA-5373;
// mobile MESITA-5431). The same list Home's Saved filter drew: the hearts,
// newest first, as Home's cards, with no rank, no ad and no score. Removing
// asks first (MESITA-4676). As on Home (the web's SavedPage, MESITA-6292):
// a Google-only heart opens the Generate sheet, and a card with the guest's
// live table there says so on its Reserve.

type Nav = {
  onOpenPlace: (id: string) => void;
  onReserve: (id: string) => void;
  onOffers: (id: string) => void;
};

export function SavedScreen({ nav, tables }: { nav: Nav; tables?: ReadonlyMap<string, CardTable> }) {
  const t = useT();
  const saved = useSaved();
  const toggle = useToggleSaved();
  const share = useSharePlace();
  const [drop, setDrop] = useState<CatalogPlace | null>(null);
  const [generate, setGenerate] = useState<GenerateTarget | null>(null);
  const generateOf = (place: CatalogPlace) => {
    const gid = place.googleId;
    return gid ? () => setGenerate({ gid, name: place.name, address: null }) : undefined;
  };

  let body;
  if (saved.isError && !saved.data) {
    body = <ErrorState title={t("me.saved.loadFailed")} message={t("bookings.list.checkConnection")} onRetry={() => void saved.refetch()} />;
  } else if (!saved.data) {
    body = (
      <View style={styles.bones}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={styles.bone} />
        ))}
      </View>
    );
  } else if (saved.data.places.length === 0) {
    body = <EmptyState icon="heart" title={t("home.catalog.savedEmptyTitle")} message={t("home.catalog.savedEmptyLine")} />;
  } else {
    body = (
      <FlashList
        data={saved.data.places}
        keyExtractor={(place) => place.id}
        contentContainerStyle={listPadding}
        ItemSeparatorComponent={Gap}
        extraData={tables}
        refreshControl={<RefreshControl refreshing={saved.isRefetching} onRefresh={() => void saved.refetch()} />}
        renderItem={({ item }) => (
          <PlaceCard
            place={item}
            saved
            showScores={false}
            table={tables?.get(item.id) ?? null}
            onOpen={() => nav.onOpenPlace(item.id)}
            onReserve={() => nav.onReserve(item.id)}
            onPrepay={() => nav.onOffers(item.id)}
            onSave={() => setDrop(item)}
            onShare={() => void share(item)}
            onGenerate={item.googleOnly ? generateOf(item) : undefined}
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
      <GenerateSheet target={generate} onClose={() => setGenerate(null)} onOpen={nav.onOpenPlace} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  bones: { padding: space.lg, gap: space.md },
  bone: { height: 120, borderRadius: radius.xl },
});

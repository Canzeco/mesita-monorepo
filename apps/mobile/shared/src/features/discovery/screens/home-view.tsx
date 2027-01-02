import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useRef, type RefObject } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { noteSeen, SEEN_CARD } from "@/lib/seen-places";
import { notePremierAd } from "@/lib/track";
import { colors, radius } from "@/theme";

import { HomeHeader } from "../components/home-header";
import { MoreFailed, RefreshFailed, Sentinel } from "../components/home-list-rows";
import { KindSkeleton, RowsSkeleton } from "../components/home-skeletons";
import { KindBar } from "../components/kind-bar";
import { LensBar } from "../components/lens-bar";
import { HomeBanner } from "../components/add-place-row";
import { Gap, listPadding } from "../components/list-gap";
import { PlaceCard, type CardTable } from "../components/place-card";
import { noneOf, type BarKey, type Kind, type Segment } from "../filters";
import { NO_PROMOS, promosOf, roundsOf } from "../home-batches";
import { type ActiveLocation, type CatalogPlace, type Point } from "../model";
import type { CatalogRank } from "../api";
import { useT } from "@/lib/i18n/useT";

// Home's drawn page: the header, the bars and the list.
// The queries, the events and the state are screens/home-screen.tsx.

export type Nav = {
  onOpenPlace: (placeId: string) => void;
  onReserve: (placeId: string) => void;
  /** The card's green Prepay: the place's Offers page (MESITA-5165). */
  onOffers: (placeId: string) => void;
  onChooseLocation: () => void;
  /** Add a place, leaning to the active location. */
  onAdd: (at: Point | null) => void;
  /** The guest's live tables, by place id (MESITA-4453): a card's Reserve says its status. */
  tables?: ReadonlyMap<string, CardTable>;
};

export type HomeState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "error"; offline: boolean }
  | { kind: "places"; places: CatalogPlace[] };

type ViewProps = Nav & {
  state: HomeState;
  /** Null while the device's storage answers. */
  location: ActiveLocation | null;
  /** The filter bar's lit item. */
  kind: Kind;
  onKind: (kind: Kind) => void;
  /** The bar's segments (filters.ts). Fewer than two draw no bar. */
  segments: readonly Segment[];
  /** The lit segment: Places for a city's list. */
  lens: BarKey;
  onLens: (key: BarKey) => void;
  /** The list's identity (the question): a change remounts it at the top. */
  listKey: string;
  isSaved: (id: string) => boolean;
  rank: CatalogRank | null;
  showScores: boolean;
  /** Another page is coming: the ring under the last row (MESITA-5351). */
  more: boolean;
  /** The next page is on its way. */
  loadingMore: boolean;
  /** The next page failed: a Try again under the last row, not the ring. */
  moreFailed: boolean;
  onMore: () => void;
  /** `at` is the card's 1-based place in the list, for the events. */
  onSave: (place: CatalogPlace, at: number) => void;
  onOpenCard?: (place: CatalogPlace, at: number) => void;
  onShare: (place: CatalogPlace) => void;
  onGenerate: (place: CatalogPlace) => void;
  refreshing: boolean;
  onRefresh: () => void;
  /** The error state's Try again: the same rank again, not a reload. */
  onRetry: () => void;
  /** The last pull failed: the old list stays, with a line above it. */
  refreshFailed: boolean;
  /** Bumps on each reload so the list remounts at the top. */
  generation: number;
  onEnd: () => void;
};

export function HomeView(props: ViewProps) {
  // A TAP ON THE LIT SEGMENT GOES TO THE TOP (Pato, 2026-11-29, MESITA-5183:
  // "if i am in nearby and i click nearby, scroll to the top"); another
  // segment's list already opens at its top (listKey remounts it).
  const listRef = useRef<FlashListRef<CatalogPlace>>(null);
  const onLens = (lens: BarKey) => {
    if (lens === props.lens)
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    else props.onLens(lens);
  };
  // The bars show once there is a point.
  const point = props.location !== null;
  const bar = props.segments.length > 1;
  // They sit outside the list: only the cards scroll.
  return (
    <View style={styles.page}>
      <HomeHeader location={props.location} onPress={props.onChooseLocation} />
      {point ? (
        <>
          {bar ? <LensBar segments={props.segments} chosen={props.lens} onSelect={onLens} /> : null}
          <KindBar chosen={props.kind} onSelect={props.onKind} />
        </>
      ) : (
        <>
          {bar ? (
            <View style={styles.lensSkeleton}>
              <Skeleton style={styles.lensBar} />
            </View>
          ) : null}
          <KindSkeleton />
        </>
      )}
      <Body {...props} listRef={listRef} />
    </View>
  );
}

function Body({
  listRef,
  ...props
}: ViewProps & {
  listRef: RefObject<FlashListRef<CatalogPlace> | null>;
}) {
  const t = useT();
  const { state, rank, isSaved } = props;
  // The React Compiler keeps both per saved set and rank: one list redraw
  // when either changes, and each row's batch round read from one id→round
  // map, never two scans of the order per row.
  const extraData = [isSaved, rank, props.tables];
  const rounds = roundsOf(rank);
  const promos =
    rank && state.kind === "places" ? promosOf(rank, rounds, state.places, props.more) : NO_PROMOS;
  if (state.kind === "loading") return <RowsSkeleton />;
  if (state.kind === "error") {
    return (
      <ErrorState
        title={t("home.catalog.failedTitle")}
        message={t("home.catalog.failedLine")}
        offline={state.offline}
        onRetry={props.onRetry}
      />
    );
  }
  if (state.kind !== "places") {
    const none = noneOf(props.kind);
    return none ? (
      <EmptyState title={none} message={t("home.catalog.noneLine")} />
    ) : (
      <EmptyState title={t("home.catalog.emptyTitle")} message={t("home.catalog.emptyLine")} />
    );
  }
  const { showScores } = props;
  return (
    <FlashList
      ref={listRef}
      key={`${props.listKey}:${props.generation}`}
      testID="catalog"
      data={state.places}
      extraData={extraData}
      keyExtractor={(place) => place.id}
      // ONE SPINNER, TOP AND BOTTOM (Pato, 2026-11-30, MESITA-5351: "use a
      // spinning bar, both if I reload the feed scrolling to the top, or when
      // I am loading the next batch"): the pull is the system's, its own
      // wheel hidden; a ring spins in the header while it reloads,
      // and under the last card while the next batch loads.
      refreshControl={
        <RefreshControl
          refreshing={props.refreshing}
          onRefresh={props.onRefresh}
          tintColor="transparent"
          colors={["transparent"]}
          progressBackgroundColor="transparent"
        />
      }
      onEndReached={props.onEnd}
      // AN AD SLOT ON SCREEN COUNTS ONCE (MESITA-6058, the web's
      // PremierAdBeacon): half the card in view, not its mount.
      viewabilityConfig={SEEN}
      onViewableItemsChanged={({ viewableItems }) => {
        if (!rank) return;
        for (const v of viewableItems) {
          const id = (v.item as CatalogPlace | undefined)?.id;
          if (id && rank.adIds.includes(id)) notePremierAd(id, "impression");
        }
      }}
      // Every card seen is a view of its place (MESITA-7470).
      viewabilityConfigCallbackPairs={SEEN_PAIRS}
      // Grey behind the boxes, so each reads as one ticket (MESITA-8205).
      style={styles.ground}
      contentContainerStyle={styles.list}
      contentInsetAdjustmentBehavior="automatic"
      ItemSeparatorComponent={Gap}
      ListHeaderComponent={
        <>
          {props.refreshing ? (
            <View style={styles.reloading}>
              <Spinner size="md" label={t("home.catalog.loadingNew")} />
            </View>
          ) : null}
          {props.refreshFailed ? <RefreshFailed /> : null}
        </>
      }
      ListFooterComponent={
        props.loadingMore ? (
          <Sentinel />
        ) : props.moreFailed ? (
          <MoreFailed onPress={props.onMore} />
        ) : props.more ? (
          <Sentinel />
        ) : null
      }
      renderItem={({ item, index }) => (
        <>
          <PlaceCard
            place={item}
            saved={props.isSaved(item.id)}
            showScores={showScores}
            ad={rank ? rank.adIds.includes(item.id) : false}
            rank={
              rank
                ? { pre: rank.preShuffle[item.id] ?? null, shown: index + 1 }
                : null
            }
            ground={colors.page}
            table={props.tables?.get(item.id) ?? null}
            onOpen={() => {
              props.onOpenCard?.(item, index + 1);
              props.onOpenPlace(item.id);
            }}
            onReserve={() => props.onReserve(item.id)}
            onPrepay={() => props.onOffers(item.id)}
            onSave={() => props.onSave(item, index + 1)}
            onShare={() => props.onShare(item)}
            onGenerate={
              item.googleOnly
                ? () => {
                    props.onOpenCard?.(item, index + 1);
                    props.onGenerate(item);
                  }
                : undefined
            }
          />
          {/* A BANNER CLOSES EACH BATCH (MESITA-5257, MESITA-5283, the
            web's CatalogRails): after every page of ranked places, before
            the next loads, and after the last row once nothing is left.
            One banner: Add a place (MESITA-6533). */}
          {promos.has(index) ? (
            <View style={styles.addRow}>
              <HomeBanner onPlace={() => props.onAdd(null)} />
            </View>
          ) : null}
        </>
      )}
    />
  );
}

/** Half a card in view is seen (MESITA-6058). */
const SEEN = { itemVisiblePercentThreshold: 50 };

const SEEN_PAIRS = [
  {
    viewabilityConfig: SEEN_CARD,
    onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item?: CatalogPlace }[] }) => {
      for (const v of viewableItems) if (v.item) noteSeen(v.item.id, "home");
    },
  },
];

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  list: listPadding,
  ground: { backgroundColor: colors.page },
  // The reload's ring over the old cards (MESITA-5351), a 64 band.
  reloading: { height: 64, alignItems: "center", justifyContent: "center" },
  addRow: { marginTop: 8 },
  // The top bar's silhouette: a 56-high band, 8 in at each side, holding a 40-high bar.
  lensSkeleton: {
    height: 56,
    justifyContent: "center",
    paddingHorizontal: 8,
    backgroundColor: colors.paper,
  },
  lensBar: { height: 40, borderRadius: radius.xl },
});

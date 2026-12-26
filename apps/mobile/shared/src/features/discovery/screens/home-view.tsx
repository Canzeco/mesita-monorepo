import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  LayoutAnimation,
  RefreshControl,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { noteSeen, SEEN_CARD } from "@/lib/seen-places";
import { notePremierAd } from "@/lib/track";
import { colors, radius } from "@/theme";

import { FamilyStrip } from "../components/family-strip";
import { HomeHeader } from "../components/home-header";
import { MoreFailed, RefreshFailed, Sentinel } from "../components/home-list-rows";
import { RowsSkeleton, StripSkeleton } from "../components/home-skeletons";
import { LensBar } from "../components/lens-bar";
import { HomeBanner } from "../components/add-place-row";
import { Gap, listPadding } from "../components/list-gap";
import { PlaceCard, type CardTable } from "../components/place-card";
import {
  type Chip,
  type BarKey,
  type ChipKey,
  type Segment,
} from "../families";
import { NO_PROMOS, promosOf, roundsOf } from "../home-batches";
import { type ActiveLocation, type CatalogPlace, type Point } from "../model";
import type { CatalogRank } from "../api";
import { useT } from "@/lib/i18n/useT";

// Home's drawn page: the header, the bar, the family row and the list.
// The queries, the events and the state are screens/home-screen.tsx.

export type Nav = {
  onOpenPlace: (placeId: string) => void;
  onReserve: (placeId: string) => void;
  /** The card's green Prepay: the place's Offers page (MESITA-5165). */
  onOffers: (placeId: string) => void;
  onChooseLocation: () => void;
  onMenu: () => void;
  /** Add a place, leaning to the active location. */
  onAdd: (at: Point | null) => void;
  /** The Categories window is up (Menu wears its open state). */
  menuOpen?: boolean;
  /** The Social segment's body: the feed, in Home's own scroller (MESITA-4758). */
  social?: ReactNode;
  /** The guest's live tables, by place id (MESITA-4453): a card's Reserve says its status. */
  tables?: ReadonlyMap<string, CardTable>;
};

export type HomeState =
  | { kind: "loading" }
  | { kind: "no-location" }
  | { kind: "social" }
  | { kind: "empty" }
  | { kind: "error"; offline: boolean }
  | { kind: "places"; places: CatalogPlace[] };

// The family row's sideways offset, kept across its remounts (MESITA-5182).
let stripX = 0;
const keepStripX = (x: number) => {
  stripX = x;
};

type ViewProps = Nav & {
  state: HomeState;
  /** Null while the device's storage answers. */
  location: ActiveLocation | null;
  chips: readonly Chip[];
  chip: ChipKey;
  onChip: (key: ChipKey) => void;
  /** The bar's segments: Places · Social with a city, Nearby · Popular ·
   *  Social with a point (MESITA-6945). */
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
  const t = useT();
  // A TAP ON THE LIT SEGMENT GOES TO THE TOP (Pato, 2026-11-29, MESITA-5183:
  // "if i am in nearby and i click nearby, scroll to the top"); another
  // segment's list already opens at its top (listKey remounts it).
  const listRef = useRef<FlashListRef<CatalogPlace>>(null);
  const onLens = (lens: BarKey) => {
    if (lens === props.lens)
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    else props.onLens(lens);
  };
  // SCROLLING DOWN HIDES THE FAMILIES (Pato, 2026-12-11, MESITA-6684: "when
  // i scroll, the categories must be hidden, only leave the sections"): the
  // row folds away while the cards go down, the bar's segments stay;
  // a scroll back up, or the top, brings it back. The row stays mounted, so
  // it keeps its own x.
  const [familiesHidden, setFamiliesHidden] = useState(false);
  const lastY = useRef(0);
  const hideFamilies = (hide: boolean) => {
    if (hide === familiesHidden) return;
    LayoutAnimation.configureNext(LayoutAnimation.create(180, "easeInEaseOut", "opacity"));
    setFamiliesHidden(hide);
  };
  const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = y - lastY.current;
    lastY.current = y;
    if (y <= 8) hideFamilies(false);
    else if (dy > 6) hideFamilies(true);
    else if (dy < -6) hideFamilies(false);
  };
  // Another lens, family or reload opens its list at the top: the row shows.
  const listKey = `${props.listKey}:${props.generation}`;
  const [shownFor, setShownFor] = useState(listKey);
  if (shownFor !== listKey) {
    setShownFor(listKey);
    setFamiliesHidden(false);
  }
  // No location: one button on the grey, over the
  // rows' silhouette.
  if (props.state.kind === "no-location") {
    return (
      <View style={styles.none} testID="empty-state">
        <View style={styles.gate}>
          <Button
            label={t("home.label.chooseLocation")}
            icon="map-pin"
            onPress={props.onChooseLocation}
          />
        </View>
      </View>
    );
  }
  // The strip shows once there is a point (the web hides it before).
  const point = props.location !== null;
  // Saved is not in the row (MESITA-5161): Me › Saved holds it.
  // NO FAMILIES ON SOCIAL (Pato, MESITA-5177: "in social remove the categories").
  const strip =
    point && props.lens !== "social" ? (
      <FamilyStrip
        chips={props.chips}
        chosen={props.chip}
        onSelect={props.onChip}
        onMenu={props.onMenu}
        menuOpen={props.menuOpen}
        startX={stripX}
        onScrollX={keepStripX}
      />
    ) : null;
  // The family row sits outside the list, under the bar: only the cards scroll.
  return (
    <View style={styles.page}>
      <HomeHeader location={props.location} onPress={props.onChooseLocation} />
      {point ? (
        <>
          {/* The bar's segments over the family row (Pato, MESITA-5176). */}
          <LensBar segments={props.segments} chosen={props.lens} onSelect={onLens} />
          {strip ? (
            <View
              style={familiesHidden ? styles.folded : null}
              pointerEvents={familiesHidden ? "none" : "auto"}
              testID={familiesHidden ? "families-hidden" : undefined}
            >
              {strip}
            </View>
          ) : null}
        </>
      ) : (
        <>
          <View style={styles.lensSkeleton}>
            <Skeleton style={styles.lensBar} />
          </View>
          <StripSkeleton />
        </>
      )}
      <Body {...props} listRef={listRef} onListScroll={onListScroll} />
    </View>
  );
}

function Body({
  listRef,
  onListScroll,
  ...props
}: ViewProps & {
  listRef: RefObject<FlashListRef<CatalogPlace> | null>;
  onListScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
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
  if (state.kind === "social") return <>{props.social}</>;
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
    const label =
      props.chips.find((c) => c.key === props.chip)?.label ?? t("app.label.places");
    return props.chip === "all" ? (
      <EmptyState title={t("home.catalog.emptyTitle")} message={t("home.catalog.emptyLine")} />
    ) : (
      <EmptyState
        title={t("home.catalog.familyEmptyTitle", { family: label })}
        message={t("home.catalog.familyEmptyLine")}
      />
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
      onScroll={onListScroll}
      scrollEventThrottle={32}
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
            likesBar={rank !== null}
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
  // No location: the grey, 24 in, the button min(320, the width).
  none: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: colors.page,
  },
  gate: { width: "100%", maxWidth: 320 },
  list: listPadding,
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
  // The families row folded away while the cards scroll down (MESITA-6684).
  folded: { height: 0, overflow: "hidden" },
});

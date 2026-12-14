import { FlashList, type FlashListRef } from "@shopify/flash-list";
import * as Location from "expo-location";
import {
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Alert,
  LayoutAnimation,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { RemoveSaved } from "@/components/remove-saved";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useCreatedPlaceIds, type CreatedPlaceIds } from "@/features/place";
import { notePremierAd, trackEvent } from "@/lib/track";
import { colors, pressedStyle, radius, text } from "@/theme";

import { FamilyStrip } from "../components/family-strip";
import {
  GenerateSheet,
  type GenerateTarget,
} from "../components/generate-sheet";
import { HomeHeader } from "../components/home-header";
import { LensBar } from "../components/lens-bar";
import { HomeBanner } from "../components/add-place-row";
import { Gap } from "../components/list-gap";
import { PlaceCard, type CardTable } from "../components/place-card";
import { cityOf, cityRadiusKm } from "../cities";
import { findDevice, HERE } from "../device";
import {
  LENSES,
  cityQuestionOf,
  homeChips,
  questionKey,
  questionOf,
  type Chip,
  type ChipKey,
  type Lens,
} from "../families";
import { useActiveLocation } from "../location-context";
import { useSharePlace } from "../share-place";
import { PAGE, roundAt, type CatalogPlace, type Point } from "../model";
import type { CatalogRank } from "../api";
import {
  useCatalog,
  useSaved,
  useToggleSaved,
} from "../queries";
import { useT } from "@/lib/i18n/useT";

type Nav = {
  onOpenPlace: (placeId: string) => void;
  onReserve: (placeId: string) => void;
  /** The card's green Prepay: the place's Offers page (MESITA-5165). */
  onOffers: (placeId: string) => void;
  onChooseLocation: () => void;
  onMenu: () => void;
  /** Add a place, leaning to the active location (the web's /search/add?lat&lng). */
  onAdd: (at: Point | null) => void;
  /** Me › Referrals, from the card closing every other batch (MESITA-6300). */
  onReferrals: () => void;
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

export function HomeScreen(nav: Nav) {
  const { location, choose, lens, selectLens, rankLens, chip, selectChip } =
    useActiveLocation();
  const onSocial = lens === "social";
  // A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): with a city
  // picked, Home ranks the city's circle with the Map and City lanes, from
  // the city's centre, and Nearby and Popular are locked ("Popular is not
  // that algorithm; block them"). Current location ranks as before: the
  // lens times the family (MESITA-5176). Social asks nothing.
  const city = cityOf(location);
  const question = city ? cityQuestionOf(cityRadiusKm(city), chip) : questionOf(rankLens, chip);
  const from = city && location ? { ...location, lat: city.lat, lng: city.lng } : (location ?? null);
  const catalog = useCatalog(from, question, !onSocial);
  const t = useT();
  // The way back to Nearby: Current location in one tap. Permission is asked
  // here, at the tap; refused or no fix, the Location window says why.
  const switchToHere = async () => {
    try {
      const now = await Location.getForegroundPermissionsAsync();
      const granted = now.granted || (await Location.requestForegroundPermissionsAsync()).granted;
      if (!granted) return nav.onChooseLocation();
      const { coords } = await findDevice();
      choose({ lat: coords.latitude, lng: coords.longitude, name: HERE });
      selectLens("nearby");
    } catch {
      nav.onChooseLocation();
    }
  };
  const onLocked = () =>
    Alert.alert(t("home.cityLock.title"), undefined, [
      { text: t("home.cityLock.notNow"), style: "cancel" },
      { text: t("home.cityLock.useHere"), onPress: () => void switchToHere() },
    ]);
  const made = useCreatedPlaceIds();
  const saved = useSaved();
  const toggle = useToggleSaved();
  const [drop, setDrop] = useState<CatalogPlace | null>(null);
  const [generate, setGenerate] = useState<GenerateTarget | null>(null);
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
      <GenerateSheet
        target={generate}
        onClose={() => setGenerate(null)}
        onOpen={nav.onOpenPlace}
      />
      <HomeView
        {...nav}
        state={state()}
        location={location === undefined ? null : (location?.name ?? null)}
        chips={homeChips()}
        chip={chip}
        onChip={(key) => {
          // Measured (the web's home_mode_view): a family asked.
          if (key !== chip || onSocial) trackEvent("home_mode_view", { mode: homeChips().find((c) => c.key === key)?.label ?? key });
          selectChip(key);
        }}
        lens={city && !onSocial ? null : lens}
        locked={city ? CITY_LOCKED : NONE_LOCKED}
        onLocked={onLocked}
        onLens={(next) => {
          trackEvent("home_mode_view", { mode: LENSES.find((l) => l.key === next)?.label ?? next });
          selectLens(next);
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
            ? setGenerate({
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

/** Locked while a city is picked (MESITA-6912). */
const CITY_LOCKED: readonly Lens[] = ["nearby", "popular"];
const NONE_LOCKED: readonly Lens[] = [];

type ViewProps = Nav & {
  state: HomeState;
  /** Null while the device's storage answers. */
  location: string | null;
  chips: readonly Chip[];
  chip: ChipKey;
  onChip: (key: ChipKey) => void;
  /** The top bar's segment (MESITA-5176). */
  /** The lit segment; null with a city picked (its list is no lens). */
  lens: Lens | null;
  onLens: (lens: Lens) => void;
  /** Segments shown locked (MESITA-6912); a tap calls `onLocked`. */
  locked?: readonly Lens[];
  onLocked?: () => void;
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
  const onLens = (lens: Lens) => {
    if (lens === props.lens)
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    else props.onLens(lens);
  };
  // SCROLLING DOWN HIDES THE FAMILIES (Pato, 2026-12-11, MESITA-6684: "when
  // i scroll, the categories must be hidden, only leave the sections"): the
  // row folds away while the cards go down, Nearby · Popular · Social stay;
  // a scroll back up, or the top, brings it back. Supersedes MESITA-5351's
  // families pinned. The row stays mounted, so it keeps its own x.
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
  // No location: the web's LocationGate, one button on the grey, over the
  // rows' silhouette.
  if (props.state.kind === "no-location") {
    return (
      <View style={styles.none} testID="empty-state">
        <View style={styles.gate}>
          <Button
            label="Choose location"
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
  // THE FAMILIES ARE PINNED UNDER THE TOP BAR, ONE HEADER (Pato, 2026-11-30,
  // MESITA-5351: "the menu of categories is not scrollable, it is a box below
  // sections … Only between categories and places"): only the cards scroll,
  // and a pull opens its gap under the families. MESITA-5182 had made the row
  // the list's header, scrolling away.
  return (
    <View style={styles.page}>
      <HomeHeader location={props.location} onPress={props.onChooseLocation} />
      {point ? (
        <>
          {/* Nearby · Popular · Social over the family row (Pato, MESITA-5176). */}
          <LensBar chosen={props.lens} onSelect={onLens} locked={props.locked} onLocked={props.onLocked} />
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
      props.chips.find((c) => c.key === props.chip)?.label ?? "Places";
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
      // wheel hidden; the web's ring spins in the header while it reloads,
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
            One banner, Your place beside Referrals (MESITA-6533). */}
          {promos.has(index) ? (
            <View style={styles.addRow}>
              <HomeBanner onPlace={() => props.onAdd(null)} onReferrals={props.onReferrals} />
            </View>
          ) : null}
        </>
      )}
    />
  );
}

/** Half a card in view is seen (MESITA-6058). */
const SEEN = { itemVisiblePercentThreshold: 50 };

/** A card's facts for the Home events (the web's tileFacts). */
function tileFacts(place: CatalogPlace, rank: number) {
  return { source: place.googleOnly ? "google" : "mesita", rank, final: place.area?.final ?? null };
}

/** Each Google card Mesita has since created is its Mesita place, where it
 *  stood (the web's withCreatedPlaces): the list keeps its order and facts;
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

/** Each ranked id's batch round, once per rank (MESITA-5429). */
function roundsOf(rank: CatalogRank | null): Map<string, number> {
  const rounds = new Map<string, number>();
  if (!rank || rank.weaves.length === 0) return rounds;
  rank.order.forEach((id, at) => {
    const round = roundAt(at, rank.weaves);
    if (round !== null && !rounds.has(id)) rounds.set(id, round);
  });
  return rounds;
}

const NO_PROMOS: ReadonlySet<number> = new Set();

/** The rows that close a batch, each followed by the banner. */
function promosOf(
  rank: CatalogRank,
  rounds: ReadonlyMap<string, number>,
  places: readonly CatalogPlace[],
  more: boolean,
): Set<number> {
  const promos = new Set<number>();
  for (let i = 0; i < places.length; i++) {
    if (closesBatch(rank, rounds, places, i, more)) promos.add(i);
  }
  return promos;
}

/** Whether row `i` closes a batch round (MESITA-5429, the web's
 *  closesBatch): the next row sits in a later round, or it is the last row
 *  loaded. An older EF with no rounds: every PAGE rows, and the last row
 *  once nothing is left. */
function closesBatch(
  rank: CatalogRank,
  rounds: ReadonlyMap<string, number>,
  places: readonly CatalogPlace[],
  i: number,
  more: boolean,
): boolean {
  const woven = rank.weaves.length > 0;
  if (i + 1 === places.length) return !more || woven;
  if (!woven) return (i + 1) % PAGE === 0;
  const here = rounds.get(places[i].id);
  const next = rounds.get(places[i + 1].id);
  return here !== undefined && next !== undefined && here !== next;
}

/** A failed pull keeps the old list; this line says so (MESITA-5170). */
function RefreshFailed() {
  const t = useT();
  return (
    <Text style={styles.refreshFailed} testID="refresh-failed">
      {t("home.catalog.refreshFailed")}
    </Text>
  );
}

/** The next batch's room (MESITA-5289) with the web's ring in it (MESITA-5351). */
function Sentinel() {
  const t = useT();
  return (
    <View style={styles.sentinel}>
      <Spinner size="md" label={t("home.catalog.loadingMore")} />
    </View>
  );
}

/** A failed next page: the list stays, and a tap asks for that page again. */
function MoreFailed({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      testID="more-failed"
      style={({ pressed }) => [styles.sentinel, pressed && pressedStyle]}
    >
      <Text role="label" tone="muted">
        {t("home.social.moreFailed")}
      </Text>
    </Pressable>
  );
}

/** The web's strip silhouette: seven 56-wide columns, a 44 circle over a 10 × 32 bar. */
function StripSkeleton() {
  return (
    <View style={styles.strip} testID="strip-skeleton">
      {Array.from({ length: 7 }, (_, i) => (
        <View key={i} style={styles.stripColumn}>
          <Skeleton style={styles.stripCircle} />
          <Skeleton style={styles.stripName} />
        </View>
      ))}
    </View>
  );
}

/** The web's RowFallback: four rows, block for block, so nothing moves when the places land. */
function RowsSkeleton() {
  return (
    <View style={styles.list} testID="home-skeleton">
      {Array.from({ length: 4 }, (_, i) => (
        <View key={i} style={[styles.row, i > 0 && styles.rowGap]}>
          <View style={styles.photo}>
            <View style={styles.square} />
            <Skeleton style={styles.photoFill} />
          </View>
          <View style={styles.info}>
            <Skeleton style={[styles.bar16, { width: "80%" }]} />
            <Skeleton style={[styles.bar12, { width: "50%" }]} />
            <Skeleton style={[styles.bar12, { width: "40%" }]} />
            <Skeleton style={[styles.bar12, { width: "60%" }]} />
            <View style={styles.bottom}>
              <Skeleton style={styles.button} />
              <View style={styles.pair}>
                <Skeleton style={[styles.button, styles.flex]} />
                <Skeleton style={[styles.button, styles.flex]} />
              </View>
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  flex: { flex: 1 },
  // The web's LocationGate: the grey, 24 in, the button min(320, the width).
  none: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: colors.page,
  },
  gate: { width: "100%", maxWidth: 320 },
  list: { padding: 8 },
  // The reload's ring over the old cards (MESITA-5351), the web's 64 band.
  reloading: { height: 64, alignItems: "center", justifyContent: "center" },
  addRow: { marginTop: 8 },
  refreshFailed: {
    ...text.body,
    color: colors.muted,
    textAlign: "center",
    paddingBottom: 8,
  },
  // Room for the next batch (MESITA-5289, the web's aspect-[4/1] sentinel):
  // half a place card under the last row while places are left.
  sentinel: { aspectRatio: 4, alignItems: "center", justifyContent: "center" },
  // The top bar's silhouette: one 36-high band, 8 in, 8 above.
  lensSkeleton: {
    height: 56,
    justifyContent: "center",
    paddingHorizontal: 8,
    backgroundColor: colors.paper,
  },
  lensBar: { height: 40, borderRadius: radius.xl },
  // The families row folded away while the cards scroll down (MESITA-6684).
  folded: { height: 0, overflow: "hidden" },
  strip: {
    flexDirection: "row",
    gap: 2,
    height: 84,
    alignItems: "center",
    paddingHorizontal: 8,
    overflow: "hidden",
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  stripColumn: { width: 56, alignItems: "center", gap: 2, paddingBottom: 4 },
  stripCircle: { width: 44, height: 44, borderRadius: radius.full },
  stripName: { width: 32, height: 10 },
  row: { flexDirection: "row" },
  rowGap: { marginTop: 8 },
  photo: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: colors.fill,
    borderTopLeftRadius: radius["2xl"],
    borderBottomLeftRadius: radius["2xl"],
  },
  square: { width: "100%", aspectRatio: 1 },
  photoFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 0,
  },
  info: {
    flex: 1,
    gap: 8,
    padding: 8,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderColor: colors.border,
    borderTopRightRadius: radius["2xl"],
    borderBottomRightRadius: radius["2xl"],
  },
  bar16: { height: 16 },
  bar12: { height: 12 },
  bottom: { marginTop: "auto", gap: 8 },
  pair: { flexDirection: "row", gap: 8 },
  button: { height: 32 },
});

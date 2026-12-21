import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { cityOf, cityRadiusKm, useActiveLocation } from "@/features/discovery";
import { type ActivityCursor, FIRST_ACTIVITY_PAGE } from "@/lib/activity-paging";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { useLiveFeed } from "@/lib/realtime";
import { noteSeen, SEEN_CARD } from "@/lib/seen-places";
import { ago } from "@/lib/when";
import { colors, radius, space } from "@/theme";

import { listFeed, type FeedItem, type FeedPage } from "../api";
import { countsAsNew } from "../new-posts";
import i18n from "@/lib/i18n/config";

// The title and body are catalog keys (MESITA-5833), the web's
// home.social.blocked.<reason>; the button stays English.
const BLOCKED: Record<string, { title: string; body: string; fix: string | null }> = {
  private: {
    title: "home.social.blocked.private.title",
    body: "home.social.blocked.private.description",
    get fix() { return i18n.t("social.label.changePrivacy"); },
  },
  minor: { title: "home.social.blocked.minor.title", body: "home.social.blocked.minor.description", fix: null },
  no_birth_year: {
    title: "home.social.blocked.no_birth_year.title",
    body: "home.social.blocked.no_birth_year.description",
    get fix() { return i18n.t("social.label.openProfile"); },
  },
};

// Two private-use characters hold the names' places while the sentence is split.
const WHO = "\ue000";
const PLACE = "\ue001";

/** "Ana liked Cosmo" in the guest's language (MESITA-5833, the web's
 *  SocialRowSentence): one catalog sentence, `home.social.row.<kind>`, whose
 *  two marked words are the name and the place, in the language's order ("A
 *  Ana le gustó Cosmo"). The names go in after the sentence is split, so a
 *  name is only ever text. */
function rowParts(sentence: string): { kind: "who" | "place" | "text"; text: string }[] {
  return sentence
    .replace(/<\/?(who|place)>/g, "")
    .split(/([\ue000\ue001])/)
    .filter((part) => part.length > 0)
    .map((part) => ({ kind: part === WHO ? "who" : part === PLACE ? "place" : "text", text: part }));
}

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;


function km(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value).toString()} km`;
}

function Face({ item }: { item: FeedItem }) {
  return (
    <View style={styles.face}>
      {item.avatarUrl ? (
        <Image source={item.avatarUrl} style={styles.faceFill} contentFit="cover" />
      ) : item.age != null ? (
        <View style={[styles.faceFill, { backgroundColor: SEX[item.sex ?? "other"] }]}>
          <Text role="label" tone="onInk">{item.age}</Text>
        </View>
      ) : (
        <View style={[styles.faceFill, { backgroundColor: colors.fill }]} />
      )}
    </View>
  );
}

/** The web's live re-read (SocialFeed's LIVE_MS): only while the feed's
 *  Realtime channel is not joined (MESITA-5814). Joined, a new post is
 *  counted from its event and nothing asks on a timer. */
const LIVE_MS = 30_000;

/** The deleted web guest app's SocialStrip (MESITA-5204): one thin grey line between Home's top
 *  bar and the first event, "Checking for new events" with a spinner while a
 *  read runs, else "Up to date". "N new posts" (MESITA-5814, the web's
 *  MESITA-5798) while the feed's channel has counted posts not loaded yet. A
 *  tap reads again. */
function Strip({ busy, held, onPress }: { busy: boolean; held: number; onPress: () => void }) {
  const t = useT();
  const words = held > 0 ? t("social.newPosts", { count: held }) : busy ? t("social.checkingEvents") : t("social.upToDate");
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("social.label.checkForNewEvents")} onPress={onPress} style={styles.strip}>
      {busy ? (
        <ActivityIndicator size="small" color={colors.muted} style={styles.stripMark} />
      ) : (
        <Icon strokeWidth={2} name="rotate-cw" size={12} color={held > 0 ? colors.ink : colors.muted} />
      )}
      <Text role="caption" tone={held > 0 ? "ink" : "muted"}>
        {words}
      </Text>
    </Pressable>
  );
}

function Row({ item, onPerson, onPlace }: { item: FeedItem; onPerson: () => void; onPlace: () => void }) {
  const t = useT();
  const sentence = t(`home.social.row.${item.kind === "saved" ? "saved" : "viewed"}`, { who: WHO, place: PLACE });
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("home.social.profileOf", { name: item.name })} onPress={onPerson} style={styles.person}>
        <Face item={item} />
        <View style={styles.sentence}>
          <Text role="small">
            {rowParts(sentence).map((part, i) =>
              part.kind === "who" ? (
                <Text key={i} role="label" style={styles.link}>{item.name}</Text>
              ) : part.kind === "place" ? (
                <Text key={i} role="label" style={styles.link}>{item.placeName}</Text>
              ) : (
                part.text
              ),
            )}
          </Text>
          <View style={styles.quiet}>
            {item.handle ? (
              <>
                <Text role="caption" tone="muted" numberOfLines={1} style={styles.handle}>@{item.handle}</Text>
                <Text role="caption" tone="muted">·</Text>
              </>
            ) : null}
            <Icon strokeWidth={2.25} name="clock" size={12} color={colors.muted} />
            <Text role="caption" tone="muted">{ago(item.at)}</Text>
            {item.distanceKm != null ? <Text role="caption" tone="muted">· {km(item.distanceKm)}</Text> : null}
          </View>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={item.placeName} onPress={onPlace}>
        {item.photo ? (
          <Image source={item.photo} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={styles.thumb}>
            <Text role="label">{item.placeName.slice(0, 1)}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

export function FeedScreen({
  onPlaces,
  onOpen,
  onOpenPlace,
  onFix,
}: {
  /** The old Places | Social row; Home's Social chip passes none (MESITA-4758). */
  onPlaces?: () => void;
  onOpen: (item: FeedItem) => void;
  onOpenPlace: (placeId: string) => void;
  onFix: () => void;
}) {
  const t = useT();
  const location = useActiveLocation().location;
  // A CITY KEEPS ITS CIRCLE (MESITA-6938): its centre and radius, read newest
  // first; a point is ranked by recency × proximity with no radius.
  const city = cityOf(location);
  const point = city
    ? { lat: city.lat, lng: city.lng, radiusKm: cityRadiusKm(city) }
    : location
      ? { lat: location.lat, lng: location.lng }
      : null;
  // NEW POSTS COUNT LIVE, AND LOAD WHEN THE GUEST ASKS (MESITA-5814, the
  // web's MESITA-5798): each feed:all event adds one to the strip; the list
  // never moves by itself until the guest taps the strip, comes back to the
  // top or pulls. The count is a hint: the load applies the real rules. After
  // time away (`resync`) the list reads again once.
  //
  // ONLY WHAT IS ON SCREEN (MESITA-5936): Home stays mounted under the other
  // tabs, so the channel is held only while this screen is focused; a return
  // rejoins and reads once. feed:all is every place's likes: with a circle
  // (the guest has a point) a like counts only at a place this list already
  // shows, so a like the feed would not show never moves the count.
  const focused = useIsFocused();
  const [held, setHeld] = useState(0);
  const resynced = useRef<(() => void) | null>(null);
  const shownPlaces = useRef<{ circle: boolean; ids: ReadonlySet<string> }>({ circle: false, ids: new Set() });
  const feedJoined = useLiveFeed((event) => {
    if (event.resync) resynced.current?.();
    else if (countsAsNew(event.id, shownPlaces.current)) setHeld((n) => n + 1);
  }, focused);
  const queryClient = useQueryClient();
  const queryKey = ["social", point?.lat ?? null, point?.lng ?? null, point?.radiusKm ?? null];
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => listFeed(point, pageParam, signal),
    // Paged by `before` and `shown` (MESITA-5994): signed out, `shown` alone.
    initialPageParam: FIRST_ACTIVITY_PAGE,
    getNextPageParam: (page) => page.cursor ?? undefined,
    enabled: location !== undefined,
    // Live, as the web (MESITA-2532): new events land at the top. Only while
    // the feed's channel is not joined (MESITA-5814), and only on screen
    // (MESITA-5936).
    refetchInterval: focused && !feedJoined ? LIVE_MS : false,
  });
  // Coming back to the top reads again (MESITA-5204); never while resting there.
  const away = useRef(false);
  const busy = query.isRefetching && !query.isFetchingNextPage;
  // A read the guest asks for (the strip, a pull, back at the top) starts
  // again from the newest page: the pages below it are dropped first, so a
  // long scroll is never read again page by page.
  const reread = () => {
    if (busy) return;
    setHeld(0);
    queryClient.setQueryData<InfiniteData<FeedPage, ActivityCursor>>(queryKey, (data) =>
      data && data.pages.length > 1 ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
    );
    void query.refetch();
  };
  useEffect(() => {
    resynced.current = reread;
  });
  const copy = useErrorCopy(query.error);
  const blocked = query.data?.pages[0]?.blocked ?? null;
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  useEffect(() => {
    shownPlaces.current = { circle: point !== null, ids: new Set(items.map((item) => item.placeId.toLowerCase())) };
  });
  const notice = blocked ? (BLOCKED[blocked] ?? { title: "home.social.unavailable", body: "", fix: null }) : null;
  return (
    <View style={styles.page}>
      {onPlaces ? <Switch onPlaces={onPlaces} social /> : null}
      {location === undefined || query.isPending ? <PageLoading /> : null}
      {/* Over a list already on screen, a failed re-read keeps the list. */}
      {query.isError && !query.data ? <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} /> : null}
      {notice ? (
        <View style={styles.pad}>
          <Text role="heading">{t(notice.title)}</Text>
          {notice.body ? <Text role="body">{t(notice.body)}</Text> : null}
          {notice.fix ? <Button label={notice.fix} kind="secondary" onPress={onFix} /> : null}
        </View>
      ) : null}
      {/* Nothing yet: centred in the page, as every empty page (Pato, MESITA-7387).
          FlashList gives its empty view no height to centre in. */}
      {query.data && !blocked && items.length === 0 && !query.hasNextPage ? (
        <ScrollView
          contentContainerStyle={styles.empty}
          refreshControl={<RefreshControl refreshing={false} onRefresh={reread} tintColor={colors.muted} />}
        >
          <Strip busy={busy} held={held} onPress={reread} />
          <EmptyState icon="users" title={t("home.social.emptyTitle")} message={t("home.social.emptyLine")} />
        </ScrollView>
      ) : query.data && !blocked ? (
        <FlashList
          data={items}
          // The row's place in the list is part of its key (MESITA-6337): signed
          // out every time is rounded to the day and every name is "Guest", so
          // two views of one place the same day are otherwise one key, and
          // FlashList draws them on one slot and leaves the rest blank.
          keyExtractor={(item, index) => `${index}-${item.placeId}-${item.kind}-${item.at}-${item.name}`}
          // A row names its place: seen, it is a view of it (MESITA-7470).
          viewabilityConfig={SEEN_CARD}
          onViewableItemsChanged={({ viewableItems }) => {
            for (const v of viewableItems) if (v.item) noteSeen((v.item as FeedItem).placeId, "social");
          }}
          contentContainerStyle={styles.list}
          scrollEventThrottle={100}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            if (y > 0) {
              away.current = true;
            } else if (away.current) {
              away.current = false;
              reread();
            }
          }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={reread} tintColor={colors.muted} />}
          ListHeaderComponent={<Strip busy={busy} held={held} onPress={reread} />}
          renderItem={({ item }) => <Row item={item} onPerson={() => onOpen(item)} onPlace={() => onOpenPlace(item.placeId)} />}
          ListFooterComponent={
            query.hasNextPage ? (
              <Button label={t("social.label.more")} kind="secondary" busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />
            ) : null
          }
        />
      ) : null}
    </View>
  );
}

function Switch({ onPlaces, social }: { onPlaces: () => void; social: boolean }) {
  const t = useT();
  return (
    <View style={styles.switch}>
      <Pressable onPress={onPlaces} accessibilityRole="button" accessibilityLabel={t("app.label.places")}>
        <Text role="label" tone={social ? "muted" : "ink"}>{t("app.label.places")}</Text>
      </Pressable>
      <Text role="label">{t("social.label.social")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { flexShrink: 1 },
  page: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space.lg, gap: space.sm },
  empty: { flexGrow: 1 },
  list: { paddingBottom: space.lg },
  strip: {
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    backgroundColor: colors.fill,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  stripMark: { transform: [{ scale: 0.6 }], width: 12, height: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  person: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md },
  sentence: { flex: 1, gap: 2 },
  link: { textDecorationLine: "underline" },
  quiet: { flexDirection: "row", alignItems: "center", gap: space.xs },
  face: { width: 44, height: 44 },
  faceFill: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: colors.fill,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  switch: {
    flexDirection: "row",
    gap: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.paper,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});

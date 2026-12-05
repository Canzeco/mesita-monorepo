import { useInfiniteQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { useLiveFeed } from "@/lib/realtime";
import { flagEmoji, placeCountry } from "@/lib/place-country";
import { colors, radius, space, type as typeRoles } from "@/theme";

import { listFeed, type FeedItem } from "../api";

const BLOCKED: Record<string, { title: string; body: string; fix: string | null }> = {
  private: {
    title: "Your profile is private",
    body: "Make it public to see what other guests view and like.",
    fix: "Change privacy",
  },
  minor: { title: "Social is for guests over 18", body: "Your profile is always private.", fix: null },
  no_birth_year: {
    title: "Add your year of birth",
    body: "Then you can see what other guests view and like.",
    fix: "Open Profile",
  },
};

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;

function ago(iso: string): string {
  const mins = Math.floor(Math.max(0, Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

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

/** The web's SocialStrip (MESITA-5204): one thin grey line between Home's top
 *  bar and the first event, "Checking for new events" with a spinner while a
 *  read runs, else "Up to date". "N new posts" (MESITA-5814, the web's
 *  MESITA-5798) while the feed's channel has counted posts not loaded yet. A
 *  tap reads again. */
function Strip({ busy, held, onPress }: { busy: boolean; held: number; onPress: () => void }) {
  const t = useT();
  const words = held > 0 ? t("social.newPosts", { count: held }) : busy ? "Checking for new events" : "Up to date";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Check for new events" onPress={onPress} style={styles.strip}>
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

/** The place's country as a flag bubble on the thumbnail's bottom-left, in
 *  the web's shape (MESITA-4711 → MESITA-5390): a 20px ink circle, ringed in
 *  paper, overlapping the corner. No known country → nothing. `address`
 *  comes straight off the EF payload (`place.address`, PLACE_CARD_COLUMNS). */
function CountryFlag({ address }: { address: string | null }) {
  const country = placeCountry(address ?? null);
  if (!country) return null;
  return (
    <View style={styles.flag}>
      <Text style={styles.flagEmoji}>{flagEmoji(country)}</Text>
    </View>
  );
}

function Row({ item, onPerson, onPlace }: { item: FeedItem; onPerson: () => void; onPlace: () => void }) {
  const verb = item.kind === "saved" ? "liked" : "viewed";
  return (
    <View style={styles.row}>
      <Pressable accessibilityLabel={`${item.name}'s profile`} onPress={onPerson} style={styles.person}>
        <Face item={item} />
        <View style={styles.sentence}>
          <Text role="small">
            <Text role="label" style={styles.link}>{item.name}</Text>
            {` ${verb} `}
            <Text role="label" style={styles.link}>{item.placeName}</Text>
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
      <Pressable accessibilityLabel={item.placeName} onPress={onPlace} style={styles.thumbWrap}>
        {item.photo ? (
          <Image source={item.photo} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={styles.thumb}>
            <Text role="label">{item.placeName.slice(0, 1)}</Text>
          </View>
        )}
        <CountryFlag address={item.address} />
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
  const location = useActiveLocation().location;
  const point = location ? { lat: location.lat, lng: location.lng } : null;
  // NEW POSTS COUNT LIVE, AND LOAD WHEN THE GUEST ASKS (MESITA-5814, the
  // web's MESITA-5798): each feed:all event adds one to the strip; the list
  // never moves by itself until the guest taps the strip, comes back to the
  // top or pulls. The count is a hint: the load applies the real rules. After
  // time away (`resync`) the list reads again once.
  const [held, setHeld] = useState(0);
  const resynced = useRef<(() => void) | null>(null);
  const feedJoined = useLiveFeed((event) => {
    if (event.resync) resynced.current?.();
    else setHeld((n) => n + 1);
  });
  const query = useInfiniteQuery({
    queryKey: ["social", point?.lat ?? null, point?.lng ?? null],
    queryFn: ({ pageParam, signal }) => listFeed(point, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: location !== undefined,
    // Live, as the web (MESITA-2532): new events land at the top. Only while
    // the feed's channel is not joined (MESITA-5814).
    refetchInterval: feedJoined ? false : LIVE_MS,
  });
  // Coming back to the top reads again (MESITA-5204); never while resting there.
  const away = useRef(false);
  const busy = query.isRefetching && !query.isFetchingNextPage;
  const reread = () => {
    if (busy) return;
    setHeld(0);
    void query.refetch();
  };
  useEffect(() => {
    resynced.current = reread;
  });
  const copy = useErrorCopy(query.error);
  const blocked = query.data?.pages[0]?.blocked ?? null;
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const notice = blocked ? (BLOCKED[blocked] ?? { title: "Social is not available.", body: "", fix: null }) : null;
  return (
    <View style={styles.page}>
      {onPlaces ? <Switch onPlaces={onPlaces} social /> : null}
      {location === undefined || query.isPending ? <Skeleton style={styles.fill} /> : null}
      {query.isError ? <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} /> : null}
      {notice ? (
        <View style={styles.pad}>
          <Text role="heading">{notice.title}</Text>
          {notice.body ? <Text role="body">{notice.body}</Text> : null}
          {notice.fix ? <Button label={notice.fix} kind="secondary" onPress={onFix} /> : null}
        </View>
      ) : null}
      {query.data && !blocked ? (
        <ScrollView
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
        >
          <Strip busy={busy} held={held} onPress={reread} />
          {items.length === 0 ? (
            <View style={styles.pad}>
              <Text role="heading">No activity yet</Text>
              <Text role="body" tone="muted">When members like or view a place, it shows up here.</Text>
            </View>
          ) : null}
          {items.map((item) => (
            <Row
              key={`${item.placeId}-${item.kind}-${item.at}-${item.name}`}
              item={item}
              onPerson={() => onOpen(item)}
              onPlace={() => onOpenPlace(item.placeId)}
            />
          ))}
          {query.hasNextPage ? (
            <Button label="More" kind="secondary" busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
}

export function Switch({ onPlaces, social }: { onPlaces: () => void; social: boolean }) {
  return (
    <View style={styles.switch}>
      <Pressable onPress={onPlaces} accessibilityRole="button" accessibilityLabel="Places">
        <Text role="label" tone={social ? "muted" : "ink"}>Places</Text>
      </Pressable>
      <Text role="label">Social</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { flexShrink: 1 },
  page: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  pad: { padding: space.lg, gap: space.sm },
  list: { paddingBottom: space.lg },
  strip: {
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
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
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  person: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md },
  sentence: { flex: 1, gap: 2 },
  link: { textDecorationLine: "underline" },
  quiet: { flexDirection: "row", alignItems: "center", gap: 4 },
  face: { width: 44, height: 44 },
  faceFill: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  thumbWrap: { position: "relative" },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: colors.fill,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  /** The web's MARK_CLASS (SocialFeed.tsx): a 20px ringed bubble, here on
   *  the thumbnail's bottom-left corner (-bottom-1 -left-1). */
  flag: {
    position: "absolute",
    bottom: -4,
    left: -4,
    width: 20,
    height: 20,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  flagEmoji: { ...typeRoles.meta },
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

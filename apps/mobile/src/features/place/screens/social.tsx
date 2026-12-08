import { useInfiniteQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n/useT";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Image } from "expo-image";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { FIRST_ACTIVITY_PAGE } from "@/lib/activity-paging";
import { ago } from "@/lib/when";
import { colors, disabledOpacity, pressedSoft, radius, space, weight } from "@/theme";

import { listPlaceActivity, type PlaceActivity } from "../api";
import { EmptyScreen } from "./menu-panel";

/** The web's home.social.blocked lines, title then description, as one
 *  sentence pair (MESITA-5833). */
const BLOCKED = {
  private: "home.social.blocked.private",
  minor: "home.social.blocked.minor",
  no_birth_year: "home.social.blocked.no_birth_year",
} as const;

const VERB = { saved: "liked", viewed: "viewed" } as const;


/** Who viewed and liked this place. The links live on Contact. */
export function Social({ placeId }: { placeId: string }) {
  const t = useT();
  const pt = usePlaceT();
  const [now] = useState(() => Date.now());
  const query = useInfiniteQuery({
    queryKey: ["place-activity", placeId],
    // Paged by `before` and `shown` (MESITA-5994): signed out, `shown` alone.
    initialPageParam: FIRST_ACTIVITY_PAGE,
    queryFn: ({ pageParam, signal }) => listPlaceActivity(placeId, pageParam, signal),
    getNextPageParam: (last) => last.cursor ?? undefined,
  });
  if (query.isPending) return <ActivitySkeleton />;
  if (query.isError) {
    return (
      <View style={[styles.card, styles.failed]}>
        <Text role="small" tone="muted" style={styles.centerText}>{t("place.social.loadFailed")}</Text>
        <View style={styles.hug}>
          <Button label="Try again" onPress={() => void query.refetch()} />
        </View>
      </View>
    );
  }
  const blocked = query.data.pages[0]?.blocked;
  if (blocked) {
    return (
      <View style={styles.card}>
        <Text role="small" tone="muted" style={styles.center}>{`${t(`${BLOCKED[blocked]}.title`)}. ${t(`${BLOCKED[blocked]}.description`)}`}</Text>
      </View>
    );
  }
  const items = query.data.pages.flatMap((page) => page.items);
  // Nobody yet: the web's empty Activity screen (PlaceDetailBody.tsx), the
  // people glyph over "No activity here", the catalog's words (MESITA-6392).
  if (items.length === 0) {
    return <EmptyScreen icon="users" title={pt("noActivityTitle")} line={pt("noActivityLine")} />;
  }
  // The web's PlaceSocialList: the face, the name bold, "liked this place",
  // a clock and how long ago under it; a hairline between rows.
  return (
    <View style={styles.card}>
      {items.map((item, index) => (
        <View key={`${item.at}-${item.kind}-${item.name}-${index}`} style={[styles.row, index > 0 && styles.rule]}>
          <Face item={item} />
          <View style={styles.words}>
            <Text role="quote" numberOfLines={2}>
              <Text role="quote" style={styles.name}>{item.name}</Text>
              {` ${VERB[item.kind]} this place`}
            </Text>
            <View style={styles.when}>
              <Icon name="clock" size={12} strokeWidth={2.25} color={colors.muted} />
              <Text role="caption" tone="muted">{ago(item.at, now)}</Text>
            </View>
          </View>
        </View>
      ))}
      {query.hasNextPage ? (
        <View style={styles.rule}>
          {/* A failed page says so; Show more stays and tries again. */}
          {query.isFetchNextPageError ? (
            <Text role="caption" tone="muted" style={styles.moreFailed}>{t("place.social.loadMoreFailed")}</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: query.isFetchingNextPage }}
            disabled={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
            style={({ pressed }) => [styles.more, query.isFetchingNextPage && styles.busy, pressed && pressedSoft]}
          >
            <Text role="label">{query.isFetchingNextPage ? "Loading…" : "Show more"}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;

/** The 44pt face (the web's Face): the photo, else the age on the sex's
 *  colour, else a grey disc. */
function Face({ item }: { item: PlaceActivity }) {
  if (item.avatarUrl) return <Image source={item.avatarUrl} style={styles.face} contentFit="cover" />;
  if (item.age != null) {
    return (
      <View style={[styles.face, { backgroundColor: SEX[item.sex ?? "other"] }]}>
        <Text role="strong" tone="onInk">{item.age}</Text>
      </View>
    );
  }
  return <View style={[styles.face, { backgroundColor: colors.fill }]} />;
}

function ActivitySkeleton() {
  return (
    <View style={styles.card}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={[styles.row, row > 0 && styles.rule]}>
          <View style={[styles.face, { backgroundColor: colors.bone }]} />
          <View style={styles.bone} />
        </View>
      ))}
    </View>
  );
}

export type { PlaceActivity };

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  center: { textAlign: "center", padding: space.xl },
  // The failed read: 24pt in, 16pt apart, the button its own width, centred.
  failed: { padding: space.xl, gap: space.lg, alignItems: "center" },
  centerText: { textAlign: "center" },
  hug: { alignSelf: "center" },
  // "Couldn't load more." 12pt above and below (MESITA-6373).
  moreFailed: { textAlign: "center", paddingVertical: space.md },
  busy: { opacity: disabledOpacity },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg },
  rule: { borderTopWidth: 1, borderColor: colors.border },
  face: { width: 44, height: 44, borderRadius: 22, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0 },
  name: { fontWeight: weight.semibold },
  when: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 2 },
  more: { height: 44, alignItems: "center", justifyContent: "center" },
  bone: { flex: 1, height: 16, borderRadius: radius.base, backgroundColor: colors.bone },
});

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { InstagramMark } from "@/components/instagram-mark";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { errorCopy, useErrorCopy } from "@/lib/error-copy";
import { openExternal } from "@/lib/open-external";
import { colors, space } from "@/theme";

import { blockPerson, getPerson, getPersonCards, HISTORY_BATCH } from "../api";
import { historyEntries, historyPage, type FilledCards } from "../history";
import { useT } from "@/lib/i18n/useT";

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;

export function PersonScreen({
  event,
  onReport,
  onBlocked,
  onOpenPlace,
}: {
  event: { placeId: string; kind: string; at: string };
  onReport: () => void;
  onBlocked: () => void;
  onOpenPlace: (placeId: string) => void;
}) {
  const t = useT();
  const member = useGate().member;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["person", event.placeId, event.kind, event.at],
    queryFn: ({ signal }) => getPerson(event, HISTORY_BATCH, signal),
  });
  const copy = useErrorCopy(query.error);
  const [tab, setTab] = useState<"viewed" | "saved">("viewed");
  // Place cards fetched after the first page (MESITA-5389), by place id;
  // keyed to the event so a different person's card starts from empty
  // (adjusted during render, never in an effect: next16-setstate-in-effect-
  // is-an-error).
  const eventKey = `${event.placeId}|${event.kind}|${event.at}`;
  const emptyFill = { key: eventKey, filled: new Map() as FilledCards, filling: false, failed: false };
  const [fillState, setFillState] = useState(() => emptyFill);
  const fill = fillState.key === eventKey ? fillState : emptyFill;
  if (fillState.key !== eventKey) setFillState(emptyFill);
  const width = useWindowDimensions().width;
  const tile = Math.floor((width - space.lg * 2 - 4) / 3);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  if (!query.data) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text role="body">{t("home.social.profileGone")}</Text>
      </ScrollView>
    );
  }
  const person = query.data;
  const block = () => {
    Alert.alert(t("home.social.blockTitle"), t("home.social.blockLine"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Block",
        style: "destructive",
        onPress: () => {
          // A failed block says so and leaves Block on the screen to try again.
          blockPerson(event).then(
            async () => {
              await queryClient.invalidateQueries({ queryKey: ["social"] });
              onBlocked();
            },
            (err: unknown) => {
              const failed = errorCopy(err, false);
              Alert.alert(t("home.social.blockFailed"), failed.offline ? t("app.error.offline") : failed.message);
            },
          );
        },
      },
    ]);
  };
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.who}>
        {person.avatarUrl ? (
          <Image source={person.avatarUrl} style={styles.face} contentFit="cover" />
        ) : person.age != null ? (
          <View style={[styles.face, { backgroundColor: SEX[person.sex ?? "other"] }]}>
            <Text role="label" tone="onInk">{person.age}</Text>
          </View>
        ) : (
          <View style={[styles.face, { backgroundColor: colors.fill }]} />
        )}
        <View style={styles.names}>
          <Text role="title">{person.name}</Text>
          {/* Instagram is back for Social (MESITA-5222): the handle opens it. */}
          {person.handle ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t(person.verified ? "social.person.instagramVerified" : "social.person.instagramUnverified", { handle: person.handle })}
              style={styles.handleRow}
              onPress={() => void openExternal(`https://www.instagram.com/${encodeURIComponent(person.handle ?? "")}/`)}
            >
              <Text role="small" tone="muted">@{person.handle}</Text>
              <InstagramMark verified={person.verified} size="md" />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.tabs}>
        {(["viewed", "saved"] as const).map((id) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={styles.tab}>
            <Text role="label" tone={tab === id ? "ink" : "muted"}>{id === "viewed" ? "Views" : "Likes"}</Text>
            {tab === id ? <View style={styles.bar} /> : null}
          </Pressable>
        ))}
      </View>
      {(() => {
        const { tiles, nextIds } = historyPage(historyEntries(person.history, tab), fill.filled, HISTORY_BATCH);
        const more = nextIds.length > 0;
        const loadMore = () => {
          setFillState((cur) => ({ ...cur, filling: true, failed: false }));
          getPersonCards(nextIds)
            .then((cards) => {
              setFillState((cur) => {
                const next = new Map(cur.filled);
                for (const id of nextIds) next.set(id, cards.get(id) ?? null);
                return { ...cur, filled: next, filling: false };
              });
            })
            .catch(() => setFillState((cur) => ({ ...cur, filling: false, failed: true })));
        };
        return (
          <>
            <View style={styles.grid}>
              {tiles.length === 0 && !more ? (
                <EmptyState icon={tab === "viewed" ? "eye" : "heart"} title={tab === "viewed" ? t("home.social.emptyViews") : t("home.social.emptyLikes")} />
              ) : (
                tiles.map((item) => (
                  <Pressable key={item.placeId} accessibilityRole="button" accessibilityLabel={item.placeName} onPress={() => onOpenPlace(item.placeId)} style={{ width: tile, height: tile }}>
                    {item.photo ? <Image source={item.photo} style={StyleSheet.absoluteFill} contentFit="cover" /> : <View style={[StyleSheet.absoluteFill, styles.tileEmpty]} />}
                    <Text role="caption" tone="onInk" numberOfLines={1} style={styles.tileName}>{item.placeName}</Text>
                  </Pressable>
                ))
              )}
            </View>
            {more ? (
              <Pressable accessibilityRole="button" disabled={fill.filling} onPress={loadMore} style={styles.more}>
                <Text role="label">{fill.filling ? t("bookings.reschedule.loading") : fill.failed ? t("home.social.moreFailed") : "Show more"}</Text>
              </Pressable>
            ) : null}
          </>
        );
      })()}
      {member ? <Button label="Report" kind="secondary" onPress={onReport} /> : null}
      {member ? <Button label="Block" kind="danger" onPress={block} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  handleRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  fill: { flex: 1 },
  page: { padding: space.lg, gap: space.md },
  who: { flexDirection: "row", alignItems: "center", gap: space.md },
  names: { flex: 1, gap: 2 },
  face: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  tabs: { flexDirection: "row" },
  tab: { flex: 1, alignItems: "center", paddingVertical: space.sm, gap: space.xs },
  bar: { height: 2, alignSelf: "stretch", backgroundColor: colors.ink },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 2 },
  more: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  tileEmpty: { backgroundColor: colors.fill },
  tileName: { position: "absolute", left: 4, right: 4, bottom: 4 },
});

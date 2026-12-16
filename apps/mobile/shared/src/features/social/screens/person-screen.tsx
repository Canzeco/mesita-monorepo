import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { errorCopy, useErrorCopy } from "@/lib/error-copy";
import { openExternal } from "@/lib/open-external";
import { colors, pressedStyle, radius, space } from "@/theme";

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
  const tile = Math.floor((width - space.lg * 2 - space.sm * 2) / 3);
  if (query.isPending) return <PersonWait tile={tile} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  if (!query.data) {
    return (
      <View style={[styles.fill, styles.gone]}>
        <EmptyState icon="user" title={t("home.social.profileGone")} />
      </View>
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
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {/* WHO, CENTRED ON WHITE (Pato, MESITA-7140), as the Me card: the face,
          the name, the handle as one grey pill that opens Instagram. */}
      <View style={styles.who}>
        {person.avatarUrl ? (
          <Image source={person.avatarUrl} style={styles.face} contentFit="cover" accessible={false} />
        ) : (
          <View style={[styles.face, { backgroundColor: person.age != null ? SEX[person.sex ?? "other"] : colors.fill }]}>
            {person.age != null ? (
              <Text role="hero" tone="onInk">{person.age}</Text>
            ) : (
              <Icon name="user" size={40} strokeWidth={1.75} color={colors.muted} />
            )}
          </View>
        )}
        <Text role="title" accessibilityRole="header" style={styles.center}>{person.name}</Text>
        {/* Instagram is back for Social (MESITA-5222): the handle opens it. */}
        {person.handle ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t(person.verified ? "social.person.instagramVerified" : "social.person.instagramUnverified", { handle: person.handle })}
            style={({ pressed }) => [styles.handle, pressed && pressedStyle]}
            onPress={() => void openExternal(`https://www.instagram.com/${encodeURIComponent(person.handle ?? "")}/`)}
          >
            <Icon name="instagram" size={16} strokeWidth={2.25} />
            <Text role="strong" numberOfLines={1} style={styles.shrink}>@{person.handle}</Text>
            <InstagramMark verified={person.verified} size="md" />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.tabs}>
        {(["viewed", "saved"] as const).map((id) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={[styles.tab, tab === id && styles.tabOn]}>
            <Icon name={id === "viewed" ? "eye" : "heart"} size={16} strokeWidth={2.25} color={tab === id ? colors.ink : colors.muted} />
            <Text role="label" tone={tab === id ? "ink" : "muted"}>{id === "viewed" ? "Views" : "Likes"}</Text>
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
                  <Pressable key={item.placeId} accessibilityRole="button" accessibilityLabel={item.placeName} onPress={() => onOpenPlace(item.placeId)} style={({ pressed }) => [{ width: tile }, styles.tile, pressed && pressedStyle]}>
                    <View style={[styles.photo, { height: tile }]}>
                      {item.photo ? <Image source={item.photo} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : <Icon name="store" size={24} strokeWidth={1.75} color={colors.muted} />}
                    </View>
                    <Text role="caption" numberOfLines={1}>{item.placeName}</Text>
                  </Pressable>
                ))
              )}
            </View>
            {more ? (
              <Button label={fill.failed ? t("home.social.moreFailed") : "Show more"} kind="grey" pill busy={fill.filling} onPress={loadMore} />
            ) : null}
          </>
        );
      })()}
      {/* Two quiet words at the foot, never the page's loudest thing. */}
      {member ? (
        <View style={styles.foot}>
          <Pressable accessibilityRole="button" accessibilityLabel="Report" onPress={onReport} style={({ pressed }) => [styles.quiet, pressed && pressedStyle]}>
            <Text role="label" tone="muted">Report</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Block" onPress={block} style={({ pressed }) => [styles.quiet, pressed && pressedStyle]}>
            <Text role="label" tone="danger">Block</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The page while it reads: its own shape, grey. */
function PersonWait({ tile }: { tile: number }) {
  return (
    <View style={[styles.fill, styles.page]}>
      <View style={styles.who}>
        <Skeleton style={styles.face} />
        <Skeleton style={styles.nameWait} />
      </View>
      <View style={styles.grid}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} style={[styles.photo, { width: tile, height: tile }]} />
        ))}
      </View>
    </View>
  );
}

const FACE = 112;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  gone: { justifyContent: "center", padding: space.lg },
  page: { padding: space.lg, gap: space.lg },
  who: { alignItems: "center", gap: space.sm, paddingTop: space.sm },
  face: { width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  center: { textAlign: "center" },
  shrink: { flexShrink: 1 },
  handle: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44, maxWidth: "100%", paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.fill },
  nameWait: { width: 140, height: 28, borderRadius: radius.md },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, flexDirection: "row", minHeight: 44, alignItems: "center", justifyContent: "center", gap: space.sm, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: colors.ink },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, rowGap: space.md },
  tile: { gap: space.xs },
  photo: { borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  foot: { flexDirection: "row", justifyContent: "center", gap: space.xl, marginTop: space.md },
  quiet: { minHeight: 44, minWidth: 72, alignItems: "center", justifyContent: "center" },
});

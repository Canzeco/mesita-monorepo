import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { HeaderButton } from "@/components/header";
import { Icon } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { ago } from "@/lib/when";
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
  const tile = Math.floor((width - space.lg * 2 - GAP) / 2);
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
  // Report and Block live behind the dots, never on the page (Pato, MESITA-7140).
  const menu = () =>
    Alert.alert(person.name, undefined, [
      { text: "Report", onPress: onReport },
      { text: "Block", style: "destructive", onPress: block },
      { text: "Cancel", style: "cancel" },
    ]);
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      <Stack.Screen options={{ headerRight: member ? () => <HeaderButton icon="more-horizontal" label={`Report or block ${person.name}`} onPress={menu} /> : undefined }} />
      <View style={styles.who}>
        {person.avatarUrl ? (
          <Image source={person.avatarUrl} style={styles.face} contentFit="cover" accessible={false} />
        ) : (
          <View style={[styles.face, { backgroundColor: person.age != null ? SEX[person.sex ?? "other"] : colors.fill }]}>
            {person.age != null ? <Text role="hero" tone="onInk">{person.age}</Text> : <Icon name="user" size={32} strokeWidth={1.75} color={colors.muted} />}
          </View>
        )}
        <View style={styles.names}>
          <Text role="hero" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{person.name}</Text>
          {/* Instagram is back for Social (MESITA-5222): the handle opens it. */}
          {person.handle ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t(person.verified ? "social.person.instagramVerified" : "social.person.instagramUnverified", { handle: person.handle })}
              hitSlop={{ top: space.sm, bottom: space.sm }}
              style={({ pressed }) => [styles.handle, pressed && pressedStyle]}
              onPress={() => void openExternal(`https://www.instagram.com/${encodeURIComponent(person.handle ?? "")}/`)}
            >
              <Icon name="instagram" size={18} strokeWidth={2.25} color={colors.muted} />
              <Text role="strong" tone="muted" numberOfLines={1} style={styles.shrink}>@{person.handle}</Text>
              <InstagramMark verified={person.verified} size="md" />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.tabs} accessibilityRole="tablist">
        {(["viewed", "saved"] as const).map((id) => {
          const on = tab === id;
          return (
            <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(id)} style={({ pressed }) => [styles.tab, on && styles.tabOn, pressed && pressedStyle]}>
              <Icon name={id === "viewed" ? "eye" : "heart"} size={18} strokeWidth={2.25} color={on ? colors.onInk : colors.ink} />
              <Text role="strong" tone={on ? "onInk" : "ink"}>{`${historyEntries(person.history, id).length} ${id === "viewed" ? "Views" : "Likes"}`}</Text>
            </Pressable>
          );
        })}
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
                // The newest place leads, the page wide; the rest two by two.
                tiles.map((item, i) => (
                  <Pressable
                    key={item.placeId}
                    accessibilityRole="button"
                    accessibilityLabel={item.placeName}
                    onPress={() => onOpenPlace(item.placeId)}
                    style={({ pressed }) => [styles.photo, i === 0 ? styles.lead : { width: tile, height: tile * 1.15 }, pressed && pressedStyle]}
                  >
                    {item.photo ? <Image source={item.photo} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : <Icon name="store" size={32} strokeWidth={1.75} color={colors.muted} />}
                    {item.photo ? <View style={styles.shade} /> : null}
                    <View style={styles.caption}>
                      <Text role={i === 0 ? "title" : "strong"} tone={item.photo ? "onInk" : "ink"} numberOfLines={i === 0 ? 1 : 2}>{item.placeName}</Text>
                      <Text role="caption" tone={item.photo ? "onInk" : "muted"}>{ago(item.at)}</Text>
                    </View>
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
      <Skeleton style={styles.tabsWait} />
      <View style={styles.grid}>
        <Skeleton style={styles.lead} />
        {[0, 1].map((i) => (
          <Skeleton key={i} style={{ width: tile, height: tile * 1.15, borderRadius: radius.panel }} />
        ))}
      </View>
    </View>
  );
}

const FACE = 84;
const GAP = 10;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  gone: { justifyContent: "center", padding: space.lg },
  page: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxl, gap: space.lg },
  who: { flexDirection: "row", alignItems: "center", gap: space.lg },
  face: { width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  names: { flex: 1, minWidth: 0, gap: space.xs },
  shrink: { flexShrink: 1 },
  handle: { flexDirection: "row", alignItems: "center", gap: 6 },
  nameWait: { flex: 1, height: 36 },
  tabs: { flexDirection: "row", gap: GAP },
  tab: { flex: 1, flexDirection: "row", height: 48, alignItems: "center", justifyContent: "center", gap: space.sm, borderRadius: radius.full, backgroundColor: colors.fill },
  tabOn: { backgroundColor: colors.ink },
  tabsWait: { height: 48, borderRadius: radius.full },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP, marginTop: -space.xs },
  photo: { borderRadius: radius.panel, overflow: "hidden", backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  lead: { width: "100%", aspectRatio: 1.45, borderRadius: radius.panel },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%", experimental_backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.76))" },
  caption: { position: "absolute", left: 14, right: 14, bottom: 12, gap: 2 },
});

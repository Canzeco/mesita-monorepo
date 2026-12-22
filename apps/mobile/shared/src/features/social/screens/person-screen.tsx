import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { HeaderButton } from "@/components/header";
import { Icon } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate } from "@/features/auth";
import { PlaceCard, useSaved, useSharePlace, useToggleSaved, type CardTable, type CatalogPlace } from "@/features/discovery";
import { openAddPlace } from "@/features/place";
import { useErrorCopy } from "@/lib/error-copy";
import { openExternal } from "@/lib/open-external";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import { getPerson, getPersonCards, HISTORY_BATCH } from "../api";
import { historyEntries, historyPage, type FilledCards } from "../history";
import { useT } from "@/lib/i18n/useT";

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;

export function PersonScreen({
  event,
  onReport,
  tables,
  nav,
}: {
  event: { placeId: string; kind: string; at: string };
  onReport: () => void;
  /** The guest's live tables, as on Home. */
  tables?: ReadonlyMap<string, CardTable>;
  nav: { onOpenPlace: (id: string) => void; onReserve: (id: string) => void; onOffers: (id: string) => void; onBid?: () => void };
}) {
  const t = useT();
  const member = useGate().member;
  const saved = useSaved();
  const toggle = useToggleSaved();
  const share = useSharePlace();
  const [drop, setDrop] = useState<CatalogPlace | null>(null);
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
  if (query.isPending) return <PersonWait />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  if (!query.data) {
    return (
      <View style={[styles.fill, styles.gone]}>
        <EmptyState icon="user" title={t("home.social.profileGone")} />
      </View>
    );
  }
  const person = query.data;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      <Stack.Screen options={{ headerRight: member ? () => <HeaderButton icon="flag" label={t("social.label.report")} onPress={onReport} /> : undefined }} />
      <RemoveSaved
        name={drop?.name ?? null}
        onCancel={() => setDrop(null)}
        onConfirm={() => {
          if (drop) toggle.mutate({ place: drop, on: false });
          setDrop(null);
        }}
      />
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
          const n = historyEntries(person.history, id).length;
          const word = id === "viewed" ? t("home.social.opens") : t("app.label.like");
          return (
            <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(id)} style={({ pressed }) => [styles.tab, on && styles.tabOn, pressed && pressedStyle]}>
              <Icon name={id === "viewed" ? "eye" : "heart"} size={18} strokeWidth={2.25} color={on ? colors.onInk : colors.ink} />
              <Text role="strong" tone={on ? "onInk" : "ink"}>{`${n} ${n === 1 ? word : `${word}s`}`}</Text>
            </Pressable>
          );
        })}
      </View>
      {(() => {
        const { places, nextIds } = historyPage(historyEntries(person.history, tab), fill.filled, HISTORY_BATCH);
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
            {places.length === 0 && !more ? (
              <EmptyState icon={tab === "viewed" ? "eye" : "heart"} title={tab === "viewed" ? t("home.social.emptyViews") : t("home.social.emptyLikes")} />
            ) : (
              // Home's own card, its buttons and all, and never when they went
              // (Pato, MESITA-7140: "like the Liked list we have in Me").
              <View style={styles.list}>
                {places.map((place) => {
                  const isSaved = saved.data?.ids.includes(place.id) ?? false;
                  const gid = place.googleOnly ? place.googleId : null;
                  return (
                    <PlaceCard
                      key={place.id}
                      place={place}
                      saved={isSaved}
                      table={tables?.get(place.id) ?? null}
                      onOpen={() => nav.onOpenPlace(place.id)}
                      onReserve={() => nav.onReserve(place.id)}
                      onPrepay={() => nav.onOffers(place.id)}
                      onBid={nav.onBid}
                      onSave={() => (isSaved ? setDrop(place) : toggle.mutate({ place, on: true }))}
                      onShare={() => void share(place)}
                      onGenerate={gid ? () => openAddPlace({ gid, name: place.name, address: null }) : undefined}
                    />
                  );
                })}
              </View>
            )}
            {more ? (
              <Button label={fill.failed ? t("home.social.moreFailed") : t("social.label.showMore")} kind="grey" pill busy={fill.filling} onPress={loadMore} />
            ) : null}
          </>
        );
      })()}
    </ScrollView>
  );
}

/** The page while it reads: its own shape, grey. */
function PersonWait() {
  return (
    <View style={[styles.fill, styles.page]}>
      <View style={styles.who}>
        <Skeleton style={styles.face} />
        <Skeleton style={styles.nameWait} />
      </View>
      <Skeleton style={styles.tabsWait} />
      <View style={styles.list}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={styles.bone} />
        ))}
      </View>
    </View>
  );
}

const FACE = 84;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  gone: { justifyContent: "center", padding: space.lg },
  page: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxl, gap: space.lg },
  who: { flexDirection: "row", alignItems: "center", gap: space.lg },
  face: { width: FACE, height: FACE, borderRadius: radius.full, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  names: { flex: 1, minWidth: 0, gap: space.xs },
  shrink: { flexShrink: 1 },
  handle: { flexDirection: "row", alignItems: "center", gap: space.sm },
  nameWait: { flex: 1, height: 36 },
  tabs: { flexDirection: "row", gap: space.sm },
  tab: { flex: 1, flexDirection: "row", height: buttonHeight.main, alignItems: "center", justifyContent: "center", gap: space.sm, borderRadius: radius.full, backgroundColor: colors.fill },
  tabOn: { backgroundColor: colors.ink },
  tabsWait: { height: buttonHeight.main, borderRadius: radius.full },
  list: { gap: space.sm },
  bone: { height: 120, borderRadius: radius.xl },
});

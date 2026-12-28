import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { MiniHeader } from "@/components/mini-header";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { SETTLING_READ_MS, walletQuery } from "../api";
import { PlaceDoors } from "../components/card-actions";
import { LastUpdated, notRefreshed } from "../components/last-updated";
import { PoweredBy } from "../components/powered-by";
import { CARD_PEEK, cardHeight, WalletCard } from "../components/wallet-card";
import { cardNote, myPlacesQuery, rowSlot, type MyPlace } from "../my-places";
import { stampsQuery } from "../stamps";

// MESITA MINI'S FIRST PAGE (MESITA-8063; Pato, 2026-12-26: "Wallet just show
// the cards", "like apple wallet"): the guest's own cards in one stack, the
// last used in front and whole, the others showing their head behind it. A tap
// opens a card alone, with what can be done there; the others wait at the foot
// and bring the stack back. A read that failed never reads as an empty
// wallet: that would look like lost money.

/** How much of each waiting card shows at the foot of an opened one. */
const TUCK = 20;
/** No more waiting cards than this are drawn. */
const TUCKED = 3;

export function MyWalletScreen({ billPlaceId, onMethod, onAdd, onOtherSignIn, go }: {
  /** The header's Method chip opens Payment methods; left out with Payments off. */
  onMethod?: () => void;
  /** The place of an open bill (features/pay reads it), or null. */
  billPlaceId: string | null;
  onAdd: () => void;
  onOtherSignIn: () => void;
  go: (path: string) => void;
}) {
  const t = useT();
  const places = useQuery(myPlacesQuery);
  const confirming = useQuery({
    ...walletQuery((read) => ({ settling: read.settling === true, places: read.purchases.filter((p) => p.ticket_status !== "failed").map((p) => p.place_id) })),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const rows = places.data;
  // One card has no stack: it stands open.
  const open = rows?.find((place) => place.place_id === picked) ?? (rows?.length === 1 ? rows[0] : null);
  const stacked = open !== null && open !== undefined && (rows?.length ?? 0) > 1;
  // A PAUSED CARD COUNTS NOTHING (MESITA-8079): the opened card's visits card
  // is asked whether the place still runs it, and Count my visit goes when it
  // does not. The list itself does not say; until this answers the button
  // shows, and its page draws no QR for a paused card either way.
  const hasVisits = open?.visits !== null && open?.visits !== undefined;
  const openStamps = useQuery({ ...stampsQuery(open?.place_id ?? ""), enabled: !!open && hasVisits });
  const paused = openStamps.data?.paused === true;
  // Android's Back closes an opened card before it leaves the app.
  useEffect(() => {
    if (!stacked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setPicked(null);
      return true;
    });
    return () => sub.remove();
  }, [stacked]);
  const height = cardHeight(width);
  const cardOf = (place: MyPlace, whole: boolean, onPress: () => void) => (
    <Card
      place={place}
      height={height}
      whole={whole}
      bill={place.place_id === billPlaceId}
      confirming={confirming.data?.places.includes(place.place_id) === true}
      onPress={onPress}
    />
  );
  const details = (place: MyPlace) => go(`/wallet/place/${encodeURIComponent(place.place_id)}`);
  const others = open && rows ? rows.filter((place) => place !== open).slice(0, TUCKED) : [];
  return (
    <View style={styles.page}>
      <MiniHeader home onMethod={onMethod} />
      {!rows && notRefreshed(places) ? (
        <ErrorState
          title={t("pay.mini.loadFailed")}
          message={t("pay.mini.creditsSafe")}
          offline={places.fetchStatus === "paused" || (places.error instanceof EdgeError && places.error.kind === "network")}
          onRetry={() => void places.refetch()}
        />
      ) : rows?.length === 0 ? (
        <View style={styles.flex}>
          <EmptyState icon="qr" title={t("pay.mini.emptyTitle")} message={t("pay.mini.emptyLine")} action={{ label: t("pay.mini.scan"), onPress: onAdd }} />
          <Button kind="quiet" label={t("pay.mini.otherSignIn")} onPress={onOtherSignIn} />
          <PoweredBy />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={places.isRefetching} onRefresh={() => void places.refetch()} tintColor={colors.muted} />}
        >
          {rows && notRefreshed(places) ? <LastUpdated at={places.dataUpdatedAt} /> : null}
          <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {!rows || width === 0 ? (
              <Skeleton style={styles.bone} />
            ) : open ? (
              <View style={styles.open}>
                {cardOf(open, true, () => details(open))}
                <PlaceDoors place={open} go={go} />
                {!hasVisits || paused ? null : (
                  <Button
                    kind="grey"
                    icon="qr"
                    label={t(open.card_owed ? "pay.mini.useReward" : "pay.mini.countVisit")}
                    onPress={() => go(`/wallet/place/${encodeURIComponent(open.place_id)}/visits`)}
                  />
                )}
                {open.reward_line ? <Text role="small" tone="muted" style={styles.centered}>{open.reward_line}</Text> : null}
              </View>
            ) : (
              // The last used card is drawn last, in front.
              <View style={{ height: height + (rows.length - 1) * CARD_PEEK }}>
                {[...rows].reverse().map((place, i) => (
                  <View key={place.place_id} style={[styles.layer, { top: i * CARD_PEEK }]}>
                    {cardOf(place, i === rows.length - 1, () => setPicked(place.place_id))}
                  </View>
                ))}
              </View>
            )}
          </View>
          {stacked ? null : <Button kind="grey" label={t("pay.mini.scan")} icon="qr" onPress={onAdd} />}
          <View style={styles.flex} />
          {stacked && width > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("pay.mini.allCards")}
              onPress={() => setPicked(null)}
              style={({ pressed }) => [styles.tuck, { height: CARD_PEEK + (others.length - 1) * TUCK }, pressed && pressedStyle]}
            >
              {[...others].reverse().map((place, i) => (
                <View key={place.place_id} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.layer, { top: i * TUCK }]}>
                  {cardOf(place, false, () => undefined)}
                </View>
              ))}
            </Pressable>
          ) : (
            <PoweredBy />
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Card({ place, height, whole, bill, confirming, onPress }: { place: MyPlace; height: number; whole: boolean; bill: boolean; confirming: boolean; onPress: () => void }) {
  const t = useT();
  const name = place.name ?? t("pay.label.aMesitaPlace");
  const amount = moneyLabel(place.credits_cents, place.currency);
  const note = cardNote(place, { bill, confirming });
  const words = (key: string) => t(key, note?.cents == null ? {} : { amount: moneyLabel(note.cents, place.currency) });
  const stamps = place.visits == null || !place.visits_goal ? null : { filled: Math.max(0, Math.min(place.visits, place.visits_goal)), total: place.visits_goal };
  // A bonus still to land is always said, beside whatever else waits here.
  const pending = place.pending_cents > 0 ? t("pay.card.pendingPlus", { amount: moneyLabel(place.pending_cents, place.currency) }) : null;
  const notes = [
    ...(note && note.key !== "pay.card.pendingPlus" ? [{ icon: note.icon, text: words(note.short ?? note.key) }] : []),
    ...(pending ? [{ icon: "clock" as const, text: pending, bonus: true }] : []),
  ];
  const said = [...notes.map((n) => n.text), stamps ? `${t("pay.stamps.title")} ${t("pay.stamps.count", stamps)}` : null].filter(Boolean);
  const slot = rowSlot(place.credits_cents, note);
  return (
    <WalletCard
      place={{ name, photo: place.photo_url }}
      height={height}
      amount={amount}
      peek={slot && { icon: slot.note?.icon ?? null, text: slot.cents == null ? words(slot.note?.short ?? slot.note?.key ?? "") : amount }}
      notes={notes}
      stamps={stamps}
      whole={whole}
      label={[t("pay.card.label", { place: name, amount }), ...said].join(", ")}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { textAlign: "center" },
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, padding: space.lg, gap: space.lg },
  open: { gap: space.md },
  layer: { position: "absolute", left: 0, right: 0 },
  // The waiting cards, cut off at the foot of the page.
  tuck: { marginHorizontal: space.sm, marginBottom: -space.lg, overflow: "hidden", borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel },
  bone: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel },
});

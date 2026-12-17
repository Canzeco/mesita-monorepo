import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, SectionList, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { shownBalances, toWallet, walletQuery } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { listPayPlacesPage } from "../api";
import { prepayBonuses, type PayPlace } from "../places";
import { BuyTip } from "./buy-tip";
import { Who } from "./places-screen";

type Row = { place: PayPlace; does: "gift" | "wait" | "buy" };

/** GIFT CREDITS' PLACES (Pato, MESITA-7242), in Pay Bill's cards: a gift comes
 *  out of the credits the guest holds AT THAT PLACE, so every place they hold
 *  some at gets Gift Credits, and the places that sell credits get Buy Credits
 *  under them. The green tip opens the Buy Credits list. While the wallet
 *  cannot send (`can_send`) the page says only what is coming. */
export function GiftPlacesScreen({ onBack, onGift, onBuyAt, onBuy }: {
  onBack: () => void;
  onGift: (placeId: string) => void;
  /** Buy Credits on a place's card: its offers. */
  onBuyAt: (placeId: string) => void;
  /** The green tip: the Buy Credits list. */
  onBuy: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { location } = useActiveLocation();
  const at = location ? { lat: location.lat, lng: location.lng } : null;
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim().length >= 2 ? query.trim() : ""), 300);
    return () => clearTimeout(id);
  }, [query]);
  // The cards Pay shows, in its order.
  const wallet = useQuery(walletQuery((read) => toWallet({ ...read, balances: shownBalances(read.balances) })));
  const open = wallet.data?.canSend === true;
  // Buy Credits' own list and key: the two pages share what they read.
  const pages = useInfiniteQuery({
    queryKey: ["pay-places-page", "prepay", at?.lat ?? null, at?.lng ?? null, q],
    queryFn: ({ pageParam, signal }) => listPayPlacesPage({ at, door: "prepay", offset: pageParam, q }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: open,
  });
  const header = <TaskHeader title="Gift Credits" line={open && at ? t("pay.pick.nearYou") : null} back={onBack} />;

  if (!wallet.data) {
    return (
      <View style={styles.page}>
        {header}
        {wallet.isError
          ? <ErrorState title={t("pay.wallet.walletFailed")} message={t("pay.checkConnection")} onRetry={() => void wallet.refetch()} />
          : <Text role="body" tone="muted" style={styles.note}>{t("pay.pick.loading")}</Text>}
      </View>
    );
  }
  if (!open) {
    return (
      <View style={styles.page}>
        {header}
        <EmptyState icon="gift" title={t("pay.wallet.sendingClosed")} message={t("pay.wallet.sendingClosedLine")} />
      </View>
    );
  }

  const listed = pages.data?.pages.flatMap((page) => page.places) ?? [];
  // Credit that can be sent, or that can be soon; a place that left Mesita
  // sends nothing.
  const held = wallet.data.cards.filter((card) => !card.gone && (card.spendableCents > 0 || card.pendingCents > 0));
  const ids = new Set(held.map((card) => card.placeId));
  const ready: Row[] = held
    .filter((card) => !q || card.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
    .map((card) => ({
      // Where it is comes from the list, when the list has the place.
      place: {
        ...(listed.find((place) => place.place_id === card.placeId) ?? { distance_m: null }),
        place_id: card.placeId,
        name: card.name,
        photo: card.photo,
        currency: card.currency,
        available_cents: card.spendableCents,
      },
      does: card.spendableCents > 0 ? "gift" : "wait",
    }));
  const toBuy: Row[] = listed
    .filter((place) => !ids.has(place.place_id) && prepayBonuses(place).some((pct) => pct !== null))
    .map((place) => ({ place, does: "buy" }));
  const sections = [
    { title: t("pay.giftPick.ready"), data: ready },
    { title: t("pay.giftPick.buyFirst"), data: toBuy },
  ].filter((section) => section.data.length > 0);

  return (
    <View style={styles.page}>
      {header}
      <BuyTip line={t("pay.giftPick.tip")} onPress={onBuy} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("pay.pick.searchPlace")}
        accessibilityLabel={t("pay.pick.searchPlace")}
        placeholderTextColor={colors.muted}
        style={styles.search}
        autoCorrect={false}
      />
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.place.place_id}
        stickySectionHeadersEnabled={false}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={pages.hasNextPage && !pages.isFetchingNextPage ? () => void pages.fetchNextPage() : undefined}
        onEndReachedThreshold={0.5}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}
        ListHeaderComponent={held.length === 0 && !q ? <None /> : undefined}
        renderSectionHeader={({ section }) => <Text role="label" tone="muted" accessibilityRole="header" style={styles.head}>{section.title}</Text>}
        renderItem={({ item }) => <GiftCard row={item} onGift={onGift} onBuyAt={onBuyAt} />}
        ListFooterComponent={
          pages.isLoading ? (
            <Text role="body" tone="muted">{t("pay.pick.loading")}</Text>
          ) : pages.isError && listed.length === 0 ? (
            <Pressable accessibilityRole="button" onPress={() => void pages.refetch()} style={styles.again}>
              <Text role="small" tone="muted">{t("pay.pick.loadFailed")}</Text>
              <Text role="label">{t("pay.checkoutRetry")}</Text>
            </Pressable>
          ) : q && sections.length === 0 && !pages.isFetching ? (
            <Text role="body" tone="muted">{t("pay.pick.noMatch", { query: q })}</Text>
          ) : undefined
        }
      />
    </View>
  );
}

/** Nothing to gift yet: what it takes. */
function None() {
  const t = useT();
  return (
    <View style={styles.none}>
      <View style={styles.mark}><Icon name="gift" size={24} strokeWidth={2.25} color={colors.paper} /></View>
      <Text role="payLine">{t("pay.giftPick.none")}</Text>
      <Text role="small" tone="muted" style={styles.center}>{t("pay.giftPick.noneLine")}</Text>
    </View>
  );
}

function GiftCard({ row: { place, does }, onGift, onBuyAt }: { row: Row; onGift: (placeId: string) => void; onBuyAt: (placeId: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  const gift = does === "gift";
  return (
    <View style={styles.card}>
      <Who place={place} name={name} />
      {does === "wait" ? (
        <Text role="small" tone="muted">{t("pay.gift.pending")}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(gift ? "pay.row.sendGift" : "pay.pick.buyAt", { place: name })}
          onPress={() => (gift ? onGift : onBuyAt)(place.place_id)}
          style={({ pressed }) => [styles.button, gift ? styles.gift : styles.buy, pressed && pressedStyle]}
        >
          <Text role="strong" tone={gift ? "onInk" : "onPrepay"}>{gift ? "Gift Credits" : "Buy Credits"}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  note: { padding: space.lg },
  search: { letterSpacing: 0, minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginTop: space.lg },
  list: { padding: space.lg },
  head: { paddingTop: space.xs, paddingBottom: space.sm },
  card: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, padding: space.lg, gap: space.md, marginBottom: space.md },
  button: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  gift: { backgroundColor: colors.giftInk },
  buy: { backgroundColor: colors.prepay },
  none: { alignItems: "center", gap: space.xs, marginBottom: space.md, paddingHorizontal: space.lg, paddingVertical: space.xl, borderRadius: radius.xl, backgroundColor: colors.fill },
  mark: { width: 48, height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.giftInk, marginBottom: space.sm },
  center: { textAlign: "center" },
  again: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});

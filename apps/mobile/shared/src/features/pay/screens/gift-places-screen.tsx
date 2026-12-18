import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { shownBalances, toWallet, walletQuery } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { listPayPlacesPage } from "../api";
import type { PayPlace } from "../places";
import { BuyTip } from "./buy-tip";
import { PlaceBox, placeListStyles, Who } from "./place-box";

type Row = { place: PayPlace; does: "gift" | "wait" | "none" };

/** GIFT CREDITS' PLACES (Pato, MESITA-7242, MESITA-7257), Buy Credits' list: a
 *  gift comes out of the credits the guest holds AT THAT PLACE, so the places
 *  they hold some at come first with Gift Credits, then every other place says
 *  No credits and has no button. The green tip opens the Buy Credits list.
 *  While the wallet cannot send (`can_send`) the page says only what is
 *  coming. */
export function GiftPlacesScreen({ onBack, onGift, onBuy }: {
  onBack: () => void;
  onGift: (placeId: string) => void;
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
  const header = <TaskHeader title={t("pay.label.giftCredits")} line={open && at ? t("pay.pick.nearYou") : null} back={onBack} />;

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
  const rest: Row[] = listed.filter((place) => !ids.has(place.place_id)).map((place) => ({ place, does: "none" }));
  const rows = [...ready, ...rest];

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
        style={placeListStyles.search}
        autoCorrect={false}
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.place.place_id}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={pages.hasNextPage && !pages.isFetchingNextPage ? () => void pages.fetchNextPage() : undefined}
        onEndReachedThreshold={0.5}
        contentContainerStyle={[placeListStyles.list, { paddingBottom: insets.bottom + space.lg }]}
        renderItem={({ item }) => <GiftCard row={item} onGift={onGift} />}
        ListFooterComponent={
          pages.isLoading ? (
            <Text role="body" tone="muted">{t("pay.pick.loading")}</Text>
          ) : pages.isError && listed.length === 0 ? (
            <Pressable accessibilityRole="button" onPress={() => void pages.refetch()} style={styles.again}>
              <Text role="small" tone="muted">{t("pay.pick.loadFailed")}</Text>
              <Text role="label">{t("pay.checkoutRetry")}</Text>
            </Pressable>
          ) : q && rows.length === 0 && !pages.isFetching ? (
            <Text role="body" tone="muted">{t("pay.pick.noMatch", { query: q })}</Text>
          ) : undefined
        }
      />
    </View>
  );
}

function GiftCard({ row: { place, does }, onGift }: { row: Row; onGift: (placeId: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  return (
    <PlaceBox>
      <Who place={place} name={name} note={does === "none" ? t("pay.pick.noCredits") : does === "wait" ? t("pay.gift.pending") : null} />
      {does === "gift" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("pay.row.sendGift", { place: name })}
          onPress={() => onGift(place.place_id)}
          style={({ pressed }) => [styles.gift, pressed && pressedStyle]}
        >
          <Text role="strong" tone="onInk">{t("pay.label.giftCredits")}</Text>
        </Pressable>
      ) : null}
    </PlaceBox>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  note: { padding: space.lg },
  gift: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.giftInk },
  again: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});

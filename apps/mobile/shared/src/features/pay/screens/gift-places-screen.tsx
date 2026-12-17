import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { shownBalances, toWallet, walletQuery } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { hasCredits, type PayPlace } from "../places";
import { BuyTip } from "./buy-tip";
import { Who } from "./places-screen";

/** GIFT CREDITS' PLACES (Pato, MESITA-7242), in Pay Bill's cards: a gift comes
 *  out of the credits the guest holds AT THAT PLACE, so the page lists only
 *  those places. Nothing is bought here: the green tip opens the Buy Credits
 *  list (MESITA-7263). While the wallet cannot send (`can_send`) the page says
 *  only what is coming. */
export function GiftPlacesScreen({ onBack, onGift, onBuy }: {
  onBack: () => void;
  onGift: (placeId: string) => void;
  /** The green tip: the Buy Credits list. */
  onBuy: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  // The cards Pay shows, in its order.
  const wallet = useQuery(walletQuery((read) => toWallet({ ...read, balances: shownBalances(read.balances) })));
  const header = <TaskHeader title="Gift Credits" back={onBack} />;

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
  if (!wallet.data.canSend) {
    return (
      <View style={styles.page}>
        {header}
        <EmptyState icon="gift" title={t("pay.wallet.sendingClosed")} message={t("pay.wallet.sendingClosedLine")} />
      </View>
    );
  }

  // Credit that can be sent, or that can be soon; a place that left Mesita
  // sends nothing.
  const held = wallet.data.cards.filter((card) => !card.gone && (card.spendableCents > 0 || card.pendingCents > 0));
  const q = query.trim().toLocaleLowerCase();
  const shown: PayPlace[] = held
    .filter((card) => card.name.toLocaleLowerCase().includes(q))
    .map((card) => ({
      place_id: card.placeId,
      name: card.name,
      photo: card.photo,
      distance_m: null,
      currency: card.currency,
      available_cents: card.spendableCents,
    }));

  return (
    <View style={styles.page}>
      {header}
      <BuyTip line={t("pay.giftPick.tip")} onPress={onBuy} />
      {held.length > 0 ? (
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t("pay.pick.searchPlace")}
          accessibilityLabel={t("pay.pick.searchPlace")}
          placeholderTextColor={colors.muted}
          style={styles.search}
          autoCorrect={false}
        />
      ) : null}
      <FlatList
        data={shown}
        keyExtractor={(place) => place.place_id}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}
        ListEmptyComponent={held.length === 0 ? <None /> : <Text role="body" tone="muted">{t("pay.pick.noMatch", { query: query.trim() })}</Text>}
        renderItem={({ item }) => <GiftCard place={item} onGift={onGift} />}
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

function GiftCard({ place, onGift }: { place: PayPlace; onGift: (placeId: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  return (
    <View style={styles.card}>
      <Who place={place} name={name} />
      {hasCredits(place) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("pay.row.sendGift", { place: name })}
          onPress={() => onGift(place.place_id)}
          style={({ pressed }) => [styles.button, pressed && pressedStyle]}
        >
          <Text role="strong" tone="onInk">Gift Credits</Text>
        </Pressable>
      ) : (
        <Text role="small" tone="muted">{t("pay.gift.pending")}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  note: { padding: space.lg },
  search: { letterSpacing: 0, minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginTop: space.lg },
  list: { padding: space.lg },
  card: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, padding: space.lg, gap: space.md, marginBottom: space.md },
  button: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.giftInk },
  none: { alignItems: "center", gap: space.xs, marginBottom: space.md, paddingHorizontal: space.lg, paddingVertical: space.xl, borderRadius: radius.xl, backgroundColor: colors.fill },
  mark: { width: 48, height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.giftInk, marginBottom: space.sm },
  center: { textAlign: "center" },
});

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space } from "@/theme";

import { AddCardRow } from "../add-card";
import { shownBalances, toWallet, walletQuery } from "../api";
import { Mark } from "./loyalty-card-screen";
import { useT } from "@/lib/i18n/useT";

// SEND GIFT'S PICKER (the web's /wallet/send, SendGiftPage, and Me › Gift,
// GiftModal; MESITA-5428): a banner saying the task, then the guest's Loyalty
// Cards; a row opens that card's Send Gift page. The empty list's Buy Credits
// opens Pay's Buy Credits list (the deleted web guest app's payModalPath("prepay")).

export function SendPickerScreen() {
  const t = useT();
  const router = useRouter();
  // The cards Pay shows, in its order (MESITA-6292, the web's `credits`).
  const wallet = useQuery(walletQuery((read) => toWallet({ ...read, balances: shownBalances(read.balances.filter((b) => !b.locked || b.spendable_cents > 0)) })));

  let body;
  if (wallet.isError && !wallet.data) {
    body = <ErrorState title={t("pay.wallet.walletFailed")} message={t("pay.checkConnection")} onRetry={() => void wallet.refetch()} />;
  } else if (!wallet.data) {
    body = [0, 1, 2].map((i) => <Skeleton key={i} style={styles.bone} />);
  } else if (!wallet.data.canSend) {
    body = <EmptyState icon="gift" title={t("pay.wallet.sendingClosed")} message={t("pay.wallet.sendingClosedLine")} />;
  } else if (wallet.data.cards.length === 0) {
    body = <EmptyState icon="gift" title={t("pay.wallet.noCards")} message={t("pay.wallet.buyFirst")} action={{ label: "Buy Credits", onPress: () => router.replace("/pay?tab=prepay") }} />;
  } else {
    // The list ends with Add loyalty card and its explainer (MESITA-6292,
    // the deleted web guest app's WalletPickers, MESITA-4115).
    body = [...wallet.data.cards.map((card) => (
      <Pressable
        key={card.placeId}
        accessibilityRole="button"
        accessibilityLabel={t("pay.row.sendGift", { place: card.name })}
        onPress={() => router.push(`/wallet/place/${card.placeId}/send`)}
        style={({ pressed }) => [styles.row, pressed && pressedStyle]}
      >
        <Mark card={card} size={40} />
        <Text role="strong" numberOfLines={1} style={styles.flex}>{card.name}</Text>
        <View style={styles.balance}>
          <Text role="numeric">{moneyLabel(card.spendableCents, card.currency)}</Text>
        </View>
        <Icon name="chevron-right" size={16} color={colors.muted} />
      </Pressable>
    )), <AddCardRow key="add" />];
  }

  return (
    <Screen>
      {/* Nothing to choose while sending is closed (MESITA-7151). */}
      {wallet.data && !wallet.data.canSend ? null : (
        <View style={styles.banner} accessibilityRole="text">
          <View style={styles.bannerMark}>
            <Icon name="gift" size={16} strokeWidth={2.5} />
          </View>
          <Text role="strong" tone="onInk">{t("pay.send.chooseCard")}</Text>
        </View>
      )}
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.ink, borderRadius: radius.xl, paddingHorizontal: space.lg, paddingVertical: space.md },
  bannerMark: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, backgroundColor: colors.paper, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.md },
  balance: { backgroundColor: colors.fill, borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: space.xs },
  bone: { height: 64, borderRadius: radius.xl },
});

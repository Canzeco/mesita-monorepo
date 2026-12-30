import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

/** HOW A CARD GETS TO PAY (Pato, 2026-12-28, MESITA-8099: the + "solo abre como
 *  un how que te dice como añade una tarjeta"): a card adds itself when the
 *  guest has credits at a place, bought there or sent by a friend. Buy credits
 *  opens the list of places, so an empty Pay leads somewhere. On the phone the
 *  camera reads a place's printed QR and opens its card (MESITA-8153). */
export function HowToAddCard({ open, onClose, onBuy, onScan }: { open: boolean; onClose: () => void; onBuy: () => void; onScan?: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.dim}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <Text role="payTitle" accessibilityRole="header">{t("pay.cards.how.title")}</Text>
          <Text role="small" tone="muted">{t("pay.cards.how.line")}</Text>
          <Pressable accessibilityRole="button" onPress={onBuy} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
            <Disc fill={colors.prepay}><Text role="payTitle" tone="onPrepay">%</Text></Disc>
            <Text role="small" style={styles.flex}>
              <Text role="paySmall">{t("pay.cards.how.buy")}</Text> {t("pay.cards.how.buyRest")}
            </Text>
            <Icon name="chevron-right" size={18} strokeWidth={2} color={colors.muted} />
          </Pressable>
          <View style={styles.row}>
            <Disc fill={colors.fill}><Icon name="gift" size={20} strokeWidth={2} /></Disc>
            <Text role="small" style={styles.flex}>
              <Text role="paySmall">{t("pay.cards.how.gift")}</Text> {t("pay.cards.how.giftRest")}
            </Text>
          </View>
          {onScan ? (
            <Pressable testID="scan-qr" accessibilityRole="button" onPress={onScan} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
              <Disc fill={colors.fill}><Icon name="qr" size={20} strokeWidth={2} /></Disc>
              <Text role="small" style={styles.flex}>
                <Text role="paySmall">{t("pay.wallet.scanTitle")}.</Text> {t("pay.wallet.scanLine")}
              </Text>
              <Icon name="chevron-right" size={18} strokeWidth={2} color={colors.muted} />
            </Pressable>
          ) : null}
          <Button kind="dark" label={t("pay.cards.how.ok")} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function Disc({ fill, children }: { fill: string; children: ReactNode }) {
  return <View style={[styles.disc, { backgroundColor: fill }]}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.dim },
  sheet: { gap: space.md, padding: space.card, borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel, backgroundColor: colors.paper },
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.md },
  disc: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
});

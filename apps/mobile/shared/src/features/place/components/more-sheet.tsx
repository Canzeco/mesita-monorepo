import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useT } from "@/lib/i18n/useT";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import { openBusinessClaim } from "../business-url";

/** The dots' and the Claim tile's menu (the web's PlaceMoreMenu, MESITA-4621; MESITA-6292):
 *  Upgrade opens Premier's Upgrade page (MESITA-6568), Claim this business opens Mesita Business's claim page,
 *  Report opens its own page (MESITA-7392), Cancel closes. */
export function MoreSheet({ open, placeId, onClose, onUpgrade, onReport }: { open: boolean; placeId: string; onClose: () => void; onUpgrade: (() => void) | null; onReport: () => void }) {
  const t = useT();
  const pt = usePlaceT();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      {/* THE SCRIM BEHIND THE CARD (MESITA-5994): a tap outside closes. */}
      <View style={styles.sheetScrim}>
        <Pressable accessibilityRole="button" accessibilityLabel={pt("wordCancel")} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheetCard}>
          <Pressable
            accessibilityRole="link"
            onPress={() => {
              onClose();
              openBusinessClaim(placeId);
            }}
            style={({ pressed }) => [styles.sheetRow, pressed && pressedStyle]}
            testID="place-claim"
          >
            <View style={styles.sheetIcon}>
              <Icon name="store" size={20} strokeWidth={2} />
            </View>
            <View style={styles.sheetWords}>
              <Text role="strong">{t("place.claim.title")}</Text>
              <Text role="small" tone="muted">{t("place.claim.sub")}</Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
          {onUpgrade ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onUpgrade();
            }}
            style={({ pressed }) => [styles.sheetRow, pressed && pressedStyle]}
            testID="place-upgrade"
          >
            <View style={styles.sheetIcon}>
              <Icon name="rocket" size={20} strokeWidth={2} />
            </View>
            <View style={styles.sheetWords}>
              <Text role="strong">{t("place.claim.upgrade")}</Text>
              <Text role="small" tone="muted">{t("place.claim.upgradeSub")}</Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onReport();
            }}
            style={({ pressed }) => [styles.sheetRow, pressed && pressedStyle]}
            testID="place-report"
          >
            <View style={styles.sheetIcon}>
              <Icon name="alert-circle" size={20} strokeWidth={2} />
            </View>
            <View style={styles.sheetWords}>
              <Text role="strong">{t("place.report.title")}</Text>
              <Text role="small" tone="muted">{t("place.report.sub")}</Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.sheetClose}>
            <Text role="strong" tone="onInk">{pt("wordCancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetScrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "flex-end", padding: space.lg },
  sheetCard: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingVertical: space.sm },
  sheetIcon: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  sheetWords: { flex: 1, minWidth: 0 },
  sheetClose: { minHeight: buttonHeight.main, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", marginTop: space.sm },
});

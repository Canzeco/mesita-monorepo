import { useRouter } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

// ADD CREDITS (the deleted web guest app's AddCreditsCardDialog, MESITA-4115): a card adds
// itself, so the row only explains how. Pay's Loyalty Cards and Send Gift's
// picker end with it (MESITA-6292, the deleted web guest app's WalletPickers).

/** The explainer: buy at a place, or a friend's gift; Find a place opens Search. */
function AddCardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.dialog}>
          <Text role="strong">{t("pay.addCard.title")}</Text>
          <Text role="small" tone="muted">{t("pay.addCard.line")}</Text>
          <Text role="label">{t("pay.home.buyAtPlace")}</Text>
          <Text role="small" tone="muted">{t("pay.home.buyLine")}</Text>
          <Text role="label">{t("pay.home.getGift")}</Text>
          <Text role="small" tone="muted">{t("pay.addCard.giftLine")}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              router.push("/search");
            }}
            style={styles.find}
          >
            <Text role="label" tone="onInk">Find a place</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
            <Text role="label" tone="muted">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** The last row of a list of Loyalty Cards, and the explainer it opens. */
export function AddCardRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
        <Text role="strong">Add Credits</Text>
      </Pressable>
      <AddCardDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: space.lg },
  dialog: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  find: { minHeight: 44, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  close: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  row: { minHeight: 64, justifyContent: "center", backgroundColor: colors.paper, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.md },
});

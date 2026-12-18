import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useWords } from "@/components/words";

import { colors, radius, space } from "@/theme";

import { Text } from "./text";
import { useT } from "@/lib/i18n/useT";

/** Asks before a hearted place leaves Saved. Saving itself stays immediate. */
export function RemoveSaved({
  name,
  onConfirm,
  onCancel,
}: {
  name: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const words = useWords();
  return (
    <Modal visible={name !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          <Text role="heading">{words.removeSavedTitle}</Text>
          <Text role="small" tone="muted">{name ? words.removeSavedNamed(name) : words.removeSavedPlace}</Text>
          <View style={styles.row}>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
              <Text role="strong">{t("app.label.cancel")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onConfirm} style={styles.remove}>
              <Text role="strong" tone="onInk">{t("app.label.remove")}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: space.lg },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  row: { flexDirection: "row", gap: space.sm, marginTop: space.md },
  cancel: { flex: 1, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  remove: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});

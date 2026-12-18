import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** Profile's one save (web-business PlaceSaveBar): what is unsaved, or
 *  Saving…, or Saved; Discard and Save changes. */
export function SaveBar({
  dirty,
  names,
  saving,
  saved,
  error,
  onDiscard,
  onSave,
}: {
  /** How many boxes hold unsaved edits. */
  dirty: number;
  names: readonly string[];
  saving: boolean;
  saved: boolean;
  error?: string | null;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const t = useT();
  const off = saving || dirty === 0;
  return (
    <View style={styles.bar}>
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={styles.state} accessibilityLiveRegion="polite">
        {saving ? (
          <>
            <Spinner size="sm" />
            <Text role="label">{t("app.label.saving")}</Text>
          </>
        ) : dirty > 0 ? (
          <>
            <View style={styles.dot} />
            <Text role="label">{dirty}{" "}{t("app.label.unsaved")}</Text>
            <Text role="caption" tone="muted" numberOfLines={1} style={styles.names}>
              {names.join(", ")}
            </Text>
          </>
        ) : saved ? (
          <>
            <Icon name="circle-check" size={16} color={colors.statusGreenInk} />
            <Text role="label">{t("app.label.saved")}</Text>
          </>
        ) : null}
      </View>
      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          disabled={off}
          onPress={onDiscard}
          style={({ pressed }) => [styles.button, styles.discard, pressed && pressedStyle, off && { opacity: disabledOpacity }]}
        >
          <Text role="label">{t("app.label.discard")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={off}
          onPress={onSave}
          style={({ pressed }) => [styles.button, styles.save, pressed && pressedStyle, off && { opacity: disabledOpacity }]}
        >
          <Text role="label" tone="onBusiness">
            {t("app.label.saveChanges")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: space.md, padding: space.md, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paperGlass, boxShadow: "0 25px 60px -15px rgba(0, 0, 0, 0.14)" },
  state: { minHeight: 20, flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.wait },
  names: { flex: 1 },
  buttons: { flexDirection: "row", gap: space.sm },
  button: { height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  discard: { flex: 1, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  save: { flex: 2, backgroundColor: colors.business },
});

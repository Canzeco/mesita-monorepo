import * as Clipboard from "expo-clipboard";
import { Pressable, StyleSheet } from "react-native";

import { Icon } from "@/components/icon";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle } from "@/theme";

/** A ticket number's copy button (the web's CopyId, MESITA-6292): the whole
 *  id goes to the clipboard, and a passing line says it did or didn't. */
export function CopyId({ id, label }: { id: string; label: string }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        void Clipboard.setStringAsync(id)
          .then(() => toast(t("tickets.copied")))
          .catch(() => toast(t("tickets.copyFailed")));
      }}
      style={({ pressed }) => [styles.button, pressed && pressedStyle]}
    >
      <Icon name="copy" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
});

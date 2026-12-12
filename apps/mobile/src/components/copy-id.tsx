import * as Clipboard from "expo-clipboard";
import { Pressable, StyleSheet } from "react-native";

import { Icon } from "@/components/icon";
import { colors, pressedStyle } from "@/theme";

/** A ticket's number, copied with one tap. `label` is spoken; `onDone` says
 *  whether it worked (lib/copied.ts). */
export function CopyId({ id, label, onDone }: { id: string; label: string; onDone: (ok: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        void Clipboard.setStringAsync(id).then(
          () => onDone(true),
          () => onDone(false),
        );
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

import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { pressedStyle, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// THE AMOUNT KEYPAD (the deleted web guest app's AmountKeypad, MESITA-4333): twelve keys, no
// phone keyboard. `pressKey` is the web's lib/pay-keypad rule: digits after
// a dot stop at two, a leading zero gives way, the whole stops at 7 digits.

export type Key = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back";

const KEYS: readonly Key[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];

export function pressKey(text: string, key: Key): string {
  if (key === "back") return text.slice(0, -1);
  if (key === ".") return text.includes(".") ? text : `${text || "0"}.`;
  const [whole, cents] = text.split(".");
  if (cents !== undefined) return cents.length >= 2 ? text : text + key;
  if (whole === "0") return key;
  return whole.length >= 7 ? text : text + key;
}

export function AmountKeypad({ onKey }: { onKey: (key: Key) => void }) {
  const t = useT();
  return (
    <View style={styles.grid}>
      {KEYS.map((key) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === "back" ? t("app.label.delete") : key}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => undefined);
            onKey(key);
          }}
          style={({ pressed }) => [styles.key, pressed && pressedStyle]}
        >
          {key === "back" ? <Icon name="delete" size={22} strokeWidth={2} /> : <Text role="title">{key}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: space.lg },
  key: { width: "33.333%", height: 56, alignItems: "center", justifyContent: "center" },
});

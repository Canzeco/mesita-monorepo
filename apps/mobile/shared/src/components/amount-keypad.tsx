import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { radius, space, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// THE AMOUNT KEYPAD (the deleted web guest app's AmountKeypad, MESITA-4333): twelve keys, no
// phone keyboard. `pressKey` is the web's lib/pay-keypad rule: digits after
// a dot stop at two, a leading zero gives way, the whole stops at 7 digits.
// It wears the design system's AmountKeypad (MESITA-7523): 56pt keys, digits
// 28pt regular in ink on paper, a pressed key shows `fill`, delete a 24pt icon.
// The page shows the amount above it, `money-huge` with its currency first.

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
  const palette = usePalette();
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
          style={({ pressed }) => [styles.key, pressed && { backgroundColor: palette.fill }]}
        >
          {key === "back" ? (
            <Icon name="delete" size={24} strokeWidth={2} color={palette.ink} />
          ) : (
            <Text role="cover" style={styles.digit}>
              {key}
            </Text>
          )}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: space.lg },
  key: { width: "33.333%", height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.md },
  digit: { fontWeight: weight.normal },
});

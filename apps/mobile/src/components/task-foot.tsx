import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

export type FootButton = {
  label: string;
  /** main: filled black. line: outlined. */
  kind?: "main" | "line";
  busy?: boolean;
  disabled?: boolean;
  /** Accessibility words, when the label alone is not enough. */
  spoken?: string;
  onPress: () => void;
};

export type TaskFootProps = {
  /** At most two, the answer to what the page asks first. */
  buttons?: readonly FootButton[];
  /** Why the first button is closed, in words, over it. */
  why?: string | null;
};

/** THE FOOT OF A TASK (MESITA-6786): its buttons, or nothing but the space the
 *  phone keeps at the bottom.
 *
 *    <TaskFoot buttons={[{ label: "Done", onPress }]} />
 */
export function TaskFoot({ buttons = [], why }: TaskFootProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  if (buttons.length === 0) return <View style={{ height: keyboard > 0 ? 0 : insets.bottom }} />;
  return (
    <View style={[styles.foot, { paddingBottom: space.md + (keyboard > 0 ? 0 : insets.bottom) }]}>
      {why ? <Text role="small" tone="muted" style={styles.why}>{why}</Text> : null}
      {buttons.map((button) => {
        const off = button.busy === true || button.disabled === true;
        const line = button.kind === "line";
        return (
          <Pressable
            key={button.label}
            accessibilityRole="button"
            accessibilityLabel={button.spoken ?? button.label}
            accessibilityState={{ disabled: off, busy: button.busy === true }}
            disabled={off}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => undefined);
              button.onPress();
            }}
            style={({ pressed }) => [styles.button, line ? styles.line : styles.main, button.disabled && styles.off, pressed && pressedStyle]}
          >
            {button.busy ? <Spinner onInk={!line} /> : null}
            <Text role="payLine" tone={line ? "ink" : "onPayBill"} style={styles.word}>{button.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  foot: { gap: space.sm, paddingTop: space.md, paddingHorizontal: space.lg, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.border },
  why: { textAlign: "center" },
  button: { minHeight: 48, flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.full },
  main: { backgroundColor: colors.payBill },
  line: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.ringRest },
  off: { opacity: disabledOpacity },
  word: { textAlign: "center", flexShrink: 1 },
});

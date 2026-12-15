import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

export type FootButton = {
  label: string;
  /** main: filled black. reserve: Reserve's red. line: outlined. */
  kind?: "main" | "reserve" | "line";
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
  /** What went wrong, over the buttons. */
  wrong?: string | null;
  /** A round arrow beside the first button: one step back. */
  back?: { spoken: string; onPress: () => void } | null;
};

/** THE FOOT OF A TASK (MESITA-6786): its buttons, or nothing but the space the
 *  phone keeps at the bottom.
 *
 *    <TaskFoot buttons={[{ label: "Done", onPress }]} />
 */
export function TaskFoot({ buttons = [], why, wrong, back }: TaskFootProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  if (buttons.length === 0) return <View style={{ height: keyboard > 0 ? 0 : insets.bottom }} />;
  return (
    <View style={[styles.foot, { paddingBottom: space.md + (keyboard > 0 ? 0 : insets.bottom) }]}>
      {wrong ? <Text role="small" tone="danger" accessibilityRole="alert" style={styles.why}>{wrong}</Text> : null}
      {why ? <Text role="small" tone="muted" style={styles.why}>{why}</Text> : null}
      {buttons.map((button, i) => {
        const off = button.busy === true || button.disabled === true;
        const line = button.kind === "line";
        const body = (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={button.spoken ?? button.label}
            accessibilityState={{ disabled: off, busy: button.busy === true }}
            disabled={off}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => undefined);
              button.onPress();
            }}
            style={({ pressed }) => [styles.button, line ? styles.line : button.kind === "reserve" ? styles.reserve : styles.main, i === 0 && back ? styles.beside : null, button.disabled && styles.off, pressed && pressedStyle]}
          >
            {button.busy ? <Spinner onInk={!line} /> : null}
            <Text role="payLine" tone={line ? "ink" : "onPayBill"} style={styles.word}>{button.label}</Text>
          </Pressable>
        );
        return i === 0 && back ? (
          <View key={i} style={styles.row}>
            <Pressable accessibilityRole="button" accessibilityLabel={back.spoken} onPress={back.onPress} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
              <Icon name="chevron-left" size={22} strokeWidth={2.25} />
            </Pressable>
            {body}
          </View>
        ) : body;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  foot: { gap: space.sm, paddingTop: space.md, paddingHorizontal: space.lg, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.border },
  why: { textAlign: "center" },
  button: { minHeight: 48, flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.full },
  main: { backgroundColor: colors.payBill },
  reserve: { backgroundColor: colors.reserve },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  beside: { flex: 1 },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.ringRest },
  line: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.ringRest },
  off: { opacity: disabledOpacity },
  word: { textAlign: "center", flexShrink: 1 },
});

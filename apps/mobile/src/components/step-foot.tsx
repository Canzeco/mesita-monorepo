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

export type StepFootProps = {
  /** At most two, the answer to what the page asks first. */
  buttons?: readonly FootButton[];
  /** Why the first button is closed, in words, over it. */
  why?: string | null;
  /** The steps, in order; `at` is the current one, from 1. `spoken` is the
   *  whole bar's words: "Step 2 of 4: Bill". Not a control. */
  steps?: { names: readonly string[]; at: number; spoken: string } | null;
};

/** THE FOOT OF A TASK (Pato, 2026-12-11: "list the steps at the bottom, not
 *  the top"): its buttons, then where the guest is.
 *
 *    <StepFoot buttons={[{ label: "Done", onPress }]} steps={{ names, at: 4, spoken }} />
 */
export function StepFoot({ buttons = [], why, steps }: StepFootProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  if (buttons.length === 0 && !steps) return null;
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
      {steps ? (
        <View style={styles.steps} accessible accessibilityRole="progressbar" accessibilityLabel={steps.spoken}>
          {steps.names.map((name, i) => (
            <View key={name} style={styles.step}>
              <View style={[styles.bar, i < steps.at && styles.barOn]} />
              <Text role={i + 1 === steps.at ? "button" : "caption"} tone={i + 1 === steps.at ? "ink" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.word}>{name}</Text>
            </View>
          ))}
        </View>
      ) : null}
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
  steps: { flexDirection: "row", gap: 6, paddingTop: space.xs },
  step: { flex: 1, gap: 6 },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.border },
  barOn: { backgroundColor: colors.ink },
});

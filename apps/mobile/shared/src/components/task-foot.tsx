import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, disabledOpacity, pressedStyle, radius, space, tileHeight } from "@/theme";

export type FootButton = {
  label: string;
  /** The design system's TaskFoot (MESITA-7514). main: paying, the `dark`
   *  capsule. reserve: every other task's main, the `primary` pink capsule
   *  with dark words. line: the second button, the `tinted` capsule. */
  kind?: "main" | "reserve" | "line";
  busy?: boolean;
  disabled?: boolean;
  /** Accessibility words, when the label alone is not enough. */
  spoken?: string;
  onPress: () => void;
};

export type TaskFootProps = {
  /** Pay Bill's buttons (MESITA-7096): grey while closed, with no line over
   *  them. Still capsules: the system has one button shape. */
  box?: boolean;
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
 *  phone keeps at the bottom. The design system's TaskFoot: capsules on the
 *  translucent bar under a hairline, main first; the step-back arrow a round
 *  grey button the buttons' height.
 *
 *    <TaskFoot buttons={[{ label: "Done", onPress }]} />
 */
export function TaskFoot({ buttons = [], why, wrong, back, box = false }: TaskFootProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  if (buttons.length === 0) return <View style={{ height: keyboard > 0 ? 0 : insets.bottom }} />;
  return (
    <View style={[styles.foot, box && styles.plain, { paddingBottom: space.lg + (keyboard > 0 ? 0 : insets.bottom) }]}>
      {wrong ? <Text role="small" tone="danger" accessibilityRole="alert" style={styles.why}>{wrong}</Text> : null}
      {why ? <Text role="small" tone="muted" style={styles.why}>{why}</Text> : null}
      {buttons.map((button, i) => {
        const off = button.busy === true || button.disabled === true;
        const line = button.kind === "line";
        const reserve = button.kind === "reserve";
        const closed = box && button.disabled === true && !button.busy;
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
            style={({ pressed }) => [styles.button, line ? styles.line : reserve ? styles.reserve : styles.main, i === 0 && back ? styles.beside : null, closed ? styles.closed : button.disabled && styles.off, pressed && pressedStyle]}
          >
            {button.busy ? <Spinner onInk={!line && !reserve} /> : null}
            <Text role="payLine" tone={closed ? "muted" : line ? "lensPillInk" : reserve ? "ink" : "onPayBill"} style={styles.word}>{button.label}</Text>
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
  foot: { gap: space.sm, paddingTop: space.md, paddingHorizontal: space.lg, backgroundColor: colors.bar, borderTopWidth: 1, borderColor: colors.hairline },
  plain: { borderTopWidth: 0 },
  closed: { backgroundColor: colors.fill },
  why: { textAlign: "center" },
  button: { minHeight: tileHeight, flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full },
  main: { backgroundColor: colors.payBill },
  reserve: { backgroundColor: colors.reserve },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  beside: { flex: 1 },
  back: { width: tileHeight, height: tileHeight, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  line: { backgroundColor: colors.lensPill },
  off: { opacity: disabledOpacity },
  word: { textAlign: "center", flexShrink: 1 },
});

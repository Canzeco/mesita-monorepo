import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, disabledOpacity, pressedStyle, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

export type TaskHeaderProps = {
  /** What it is: "Pay Bill", "Voucher". */
  title: string;
  /** One grey line under it: the place. */
  line?: string | null;
  /** The place opens its own page. */
  onLine?: (() => void) | null;
  /** The left slot of a PAGE: an arrow. */
  back?: (() => void) | null;
  /** The left slot of a TASK: a word that leaves it. `spoken` is its
   *  accessibility words when the word alone does not say what it ends.
   *  Neither this nor `back`: the page's own buttons leave. */
  leave?: { label: string; spoken?: string; disabled?: boolean; onPress: () => void } | null;
  /** The right slot: the clock, or nothing. */
  right?: ReactNode;
  /** A TASK's steps, in order, drawn as short segments with no words; `at` is
   *  the current one, from 1. `spoken` is what a screen reader hears: "Step 2
   *  of 4: Bill". Not a control. A ticket wears `progress` instead. */
  steps?: { names: readonly string[]; at: number; spoken: string } | null;
  /** A TICKET's bar, with its words (ticket-progress.tsx, MESITA-7141). */
  progress?: ReactNode;
  /** Inside a <Sheet>, which already starts under the status bar. */
  inSheet?: boolean;
};

/** THE ONE HEADER OF PAY, TICKETS AND RESERVE (Pato, 2026-12-12: "have a
 *  standard and keep it clean"): how to leave, what it is and where, the
 *  clock; then a task's steps, one short segment each; a hairline closes it.
 *  The design system's TaskHeader (assets/design-system/build.py, MESITA-7514):
 *  the leaving word in tint-text 17, the title 17 semibold, the place 13 muted,
 *  the steps ink over fill-strong. No circle, no pill. It pads the status
 *  bar, so its route hides the stack header (lint/check-top-band.mjs).
 *
 *    <TaskHeader title="Pay Bill" line="Taquería Orinoco" leave={{ label: "Cancel", onPress }}
 *      right={<Text role="taskClock">8:52</Text>} steps={{ names, at: 3, spoken }} />
 */
export function TaskHeader({ title, line, onLine, back, leave, right, steps, progress, inSheet }: TaskHeaderProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: inSheet ? 0 : insets.top }]}>
      <View style={styles.row}>
        <View style={styles.side}>
          {back ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.back")} onPress={back} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
              <Icon name="chevron-left" size={24} strokeWidth={2} />
            </Pressable>
          ) : leave ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={leave.spoken ?? leave.label}
              accessibilityState={{ disabled: leave.disabled === true }}
              disabled={leave.disabled}
              onPress={leave.onPress}
              style={({ pressed }) => [styles.leave, leave.disabled && styles.off, pressed && pressedStyle]}
            >
              <Text role="taskAction" tone="tabActive" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{leave.label}</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable accessible={onLine ? undefined : false} accessibilityRole={onLine ? "link" : undefined} disabled={!onLine} onPress={onLine ?? undefined} style={({ pressed }) => [styles.names, pressed && pressedStyle]}>
          <Text role="taskTitle" accessibilityRole="header" numberOfLines={1} style={styles.word}>{title}</Text>
          {line ? <Text role="taskLine" tone="muted" numberOfLines={1} style={styles.word}>{line}</Text> : null}
        </Pressable>
        <View style={[styles.side, styles.end]}>{right}</View>
      </View>
      {steps ? (
        <View style={styles.steps} accessible accessibilityRole="progressbar" accessibilityLabel={steps.spoken} accessibilityValue={{ min: 1, max: steps.names.length, now: steps.at }}>
          {steps.names.map((name, i) => (
            <View key={name} style={[styles.step, i < steps.at && styles.done]} />
          ))}
        </View>
      ) : null}
      {progress}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.hairline },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 52, paddingHorizontal: space.lg },
  // Both sides grow alike, so the title stays in the middle.
  side: { flex: 1, minWidth: 56, alignItems: "flex-start" },
  end: { alignItems: "flex-end" },
  names: { flexShrink: 1, maxWidth: "62%", alignItems: "center" },
  word: { textAlign: "center" },
  back: { width: 44, height: 44, marginLeft: -18, alignItems: "center", justifyContent: "center" },
  leave: { minWidth: 44, minHeight: 44, justifyContent: "center" },
  off: { opacity: disabledOpacity },
  steps: { flexDirection: "row", gap: space.xs, paddingTop: 6, paddingHorizontal: space.lg, paddingBottom: space.md },
  step: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.bone },
  done: { backgroundColor: colors.ink },
});

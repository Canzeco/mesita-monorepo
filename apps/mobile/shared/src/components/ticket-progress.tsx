import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import type { StatusTone } from "@/components/status-box";
import { colors, space } from "@/theme";

/** Filled by lib/ticket-progress.ts from the ticket's type and status. */
export type Progress = {
  steps: readonly string[];
  /** The step it stands on, from 0: that one and those before are filled. */
  at: number;
  /** The status's colour: the step it stands on wears it. */
  tone: StatusTone;
  /** It ended here, short of the road: nothing follows. */
  ended: boolean;
};

const TONE = {
  green: { bar: colors.statusGreenInk, ink: "statusGreenInk" },
  amber: { bar: colors.statusAmberInk, ink: "statusAmberInk" },
  blue: { bar: colors.statusBlueInk, ink: "statusBlueInk" },
  grey: { bar: colors.statusGreyInk, ink: "statusGreyInk" },
  red: { bar: colors.statusRedInk, ink: "statusRedInk" },
} as const;

/** THE BAR AT THE TOP OF EVERY TICKET (Pato, MESITA-7141): one segment and
 *  its word for each step of its life, ink where it has been, its status's
 *  colour where it stands, `fill-strong` for what is still to come. It only says where
 *  the ticket is; nothing on it is a button. The steps of each type are
 *  lib/ticket-progress.ts. */
export function TicketProgress({ progress }: { progress: Progress }) {
  const { steps, at, tone, ended } = progress;
  const now = TONE[tone];
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={steps[at]}
      accessibilityValue={{ min: 1, max: ended ? at + 1 : steps.length, now: at + 1 }}
    >
      {steps.map((step, i) => (
        <View key={i} style={styles.step}>
          <View style={[styles.bar, i < at && styles.done, i === at && { backgroundColor: now.bar }]} />
          <Text role={i === at ? "status" : "caption"} tone={i === at ? now.ink : i < at ? "ink" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.word}>
            {step}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.xs, paddingTop: space.xs, paddingBottom: space.md, paddingHorizontal: space.lg },
  step: { flex: 1, gap: 6 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.bone },
  done: { backgroundColor: colors.ink },
  word: { textAlign: "center" },
});

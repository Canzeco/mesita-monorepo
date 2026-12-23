import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import { FreeRow, PlainCard } from "../components/settings-card";
import { SETUP_STEPS, type StepKey, type StepStates } from "./onboarding";

/** PAYMENTS' SETUP (MESITA-7407, the web's OnboardingView): a place that never
 *  held a live balance limit sees one card of three steps (MESITA-7661; four
 *  while the terms ask for a guarantor, MESITA-7125) and nothing else. A step asking for
 *  something now is tinted and carries the one button (the third step carries a row a
 *  capacity, each with its own, MESITA-7752); a done step wears an ink
 *  tick and says Done. */
export function SetupSteps({ title, status, say, action, below, guarantor }: { title: string; guarantor: boolean; status: StepStates; say: Record<StepKey, string>; action: Partial<Record<StepKey, ReactNode>>; /** Rows under a step's words (MESITA-7752: the two capacities). */ below?: Partial<Record<StepKey, ReactNode>> }) {
  return (
    <PlainCard title={title}>
      {SETUP_STEPS.filter((s) => guarantor || s.key !== "guarantor").map(({ key, title: name }, i) => {
        const n = i + 1;
        const done = status[key] === "done";
        const now = status[key] === "open" || status[key] === "rejected" || status[key] === "review";
        return (
          <FreeRow key={key} style={[styles.step, now && styles.now]}>
            <View style={[styles.circle, done ? styles.circleDone : now ? styles.circleNow : styles.circleLater]}>
              {done ? (
                <Icon name="check" size={18} strokeWidth={3} color={colors.onInk} />
              ) : (
                <Text role="strong" tone={now ? "onBusiness" : "muted"} style={styles.bold}>
                  {n}
                </Text>
              )}
            </View>
            <View style={styles.words}>
              <Text role="strong" accessibilityRole="header" accessibilityLabel={`Step ${n}: ${name}`}>
                {name}
              </Text>
              <Text role="small" tone="muted">
                {say[key]}
              </Text>
              {now && action[key] ? <View style={styles.act}>{action[key]}</View> : null}
              {(now || done) && below?.[key] ? <View style={styles.below}>{below[key]}</View> : null}
            </View>
            {done ? <StatusBox status={{ label: "Done", tone: "green" }} /> : null}
          </FreeRow>
        );
      })}
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.lg, paddingVertical: 20 },
  now: { backgroundColor: colors.wineWash },
  circle: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  circleDone: { backgroundColor: colors.ink },
  circleNow: { backgroundColor: colors.wine },
  circleLater: { borderWidth: 2, borderColor: colors.border },
  words: { flex: 1, minWidth: 0, gap: space.xs },
  act: { alignItems: "flex-start", paddingTop: space.sm },
  below: { marginTop: space.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.paper },
  bold: { fontWeight: "700" },
});

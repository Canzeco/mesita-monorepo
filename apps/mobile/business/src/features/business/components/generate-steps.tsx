import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, space } from "@/theme";

import type { BusinessT } from "../access/words";

const STEPS = [
  { at: 0, key: "profile.generateReading" },
  { at: 3000, key: "profile.generateWriting" },
  { at: 8000, key: "profile.generateAlmost" },
] as const;

/** A new place's create steps (web-business GenerateSteps): three bars on a
 *  timer, never past the last. */
export function GenerateSteps({ t }: { t: BusinessT }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = STEPS.slice(1).map((s, i) => setTimeout(() => setStep(i + 1), s.at));
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <View style={styles.bars}>
        {STEPS.map((s, i) => (
          <View key={s.key} style={[styles.bar, { backgroundColor: i <= step ? colors.ink : colors.fill }]} />
        ))}
      </View>
      <Text role="label">{t(STEPS[step].key)}…</Text>
      <Text role="caption" tone="muted">
        {t("profile.generateAbout")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: space.sm },
  bars: { flexDirection: "row", gap: 4 },
  bar: { width: 24, height: 4, borderRadius: 2 },
});

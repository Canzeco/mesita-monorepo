import { StyleSheet, View } from "react-native";

import { pad, slotMinutes } from "@/generated/shared/lib/place-time";
import { slotClock } from "@/lib/clock";
import { useT } from "@/lib/i18n/useT";
import { radius, space } from "@/theme";

import type { ReserveWindow } from "../api";
import { Box } from "./box";
import { Choice } from "./choice";
import i18n from "@/lib/i18n/config";

const OPTIONS: readonly { value: ReserveWindow; label: string }[] = [
  { value: 0, get label() { return i18n.t("bookings.label.exact"); } },
  { value: 30, get label() { return i18n.t("bookings.label.n30Min"); } },
  { value: 60, get label() { return i18n.t("bookings.label.n1Hour"); } },
];

function shifted(time: string, minutes: number): string {
  const total = (((slotMinutes(time) + minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** HOW FLEXIBLE: the times Mesita may take without asking again. */
export function WindowPicker({ time, value, onChange }: { time: string; value: ReserveWindow; onChange: (next: ReserveWindow) => void }) {
  const t = useT();
  const range = value === 0 ? slotClock(time) : `${slotClock(shifted(time, -value))} – ${slotClock(shifted(time, value))}`;
  return (
    <Box
      title={t("bookings.reserve.howFlexible")}
      line={value === 0 ? t("bookings.reserve.windowOnly", { range }) : t("bookings.reserve.windowTry", { time: slotClock(time), range })}
    >
      <View style={styles.row}>
        {OPTIONS.map((option) => (
          <Choice key={option.value} label={option.label} on={value === option.value} onPress={() => onChange(option.value)} style={styles.pill} />
        ))}
      </View>
    </Box>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  pill: { flexGrow: 1, flexBasis: 0, minHeight: 44, borderRadius: radius.full, paddingHorizontal: space.xs },
});

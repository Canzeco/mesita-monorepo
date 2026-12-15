import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { slotParts } from "@/lib/clock";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { openSlots, resolveSlot, WEEK_HEAD, type DateOption, type WeeklyHours } from "../slots";
import { Box } from "./box";
import { Choice } from "./choice";

/** THE DAY AND THE TIME, for a new table and for a moved one: every bookable
 *  day of the month ahead under its weekday (MESITA-5378), then one grid of
 *  the times still open that day, in clock order. */
export function WhenPicker({ options, hours, tz, date, time, onPick }: {
  options: readonly DateOption[];
  hours: WeeklyHours | null;
  tz: string | null | undefined;
  date: string;
  time: string;
  onPick: (next: { date: string; time: string }) => void;
}) {
  const t = useT();
  const times = openSlots(date, hours, tz);
  // AM and PM are said once, over their own times; a 24-hour language says neither.
  const halves = [...new Set(times.map((slot) => slotParts(slot.time)[1]))];
  return (
    <>
      <Box title={t("bookings.reserve.date")} aside={options[0]?.monthYear}>
        <View style={styles.grid}>
          {WEEK_HEAD.map((d) => (
            <View key={d} style={styles.day} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text role="caption" tone="muted" style={styles.center}>{d}</Text>
            </View>
          ))}
          {Array.from({ length: options[0]?.column ?? 0 }, (_, i) => <View key={`blank-${i}`} style={styles.day} />)}
          {options.map((day, index) => {
            const on = date === day.iso;
            return (
              <View key={day.iso} style={styles.day}>
                <Choice
                  bare
                  role="strong"
                  label={String(day.day)}
                  spoken={`${day.weekday} ${day.day} ${day.month}${day.disabled ? ", no times" : ""}`}
                  on={on}
                  dead={day.disabled}
                  onPress={() => onPick({ date: day.iso, time: resolveSlot(day.iso, time || null, hours, tz) ?? "" })}
                  style={styles.round}
                >
                  {/* Today's dot; the first of the next month says its month. */}
                  {index === 0 ? <View style={[styles.today, on && styles.todayOn]} /> : day.day === 1 ? <Text role="meta" tone={on ? "onInk" : "muted"} style={styles.month}>{day.month}</Text> : null}
                </Choice>
              </View>
            );
          })}
        </View>
      </Box>
      <Box title={t("bookings.reserve.time")} aside={halves[0]} line={times.length === 0 ? t("bookings.reserve.noTimes") : null}>
        {halves.map((half, i) => (
          <View key={half} style={styles.half}>
            {i > 0 ? <Text role="small" tone="muted" style={styles.end}>{half}</Text> : null}
            <View style={styles.grid}>
              {times.filter((slot) => slotParts(slot.time)[1] === half).map((slot) => (
                <View key={slot.time} style={styles.slot}>
                  <Choice label={slotParts(slot.time)[0]} spoken={slotParts(slot.time).join(" ").trim()} on={time === slot.time} onPress={() => onPick({ date, time: slot.time })} style={styles.pill} />
                </View>
              ))}
            </View>
          </View>
        ))}
      </Box>
    </>
  );
}

const styles = StyleSheet.create({
  // The cells pad their chips, so the grid's edge lines up with its title.
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3, rowGap: 6 },
  day: { width: "14.2857%", alignItems: "center" },
  center: { textAlign: "center" },
  round: { width: 42, height: 42, borderRadius: 21 },
  today: { position: "absolute", bottom: 5, width: 4, height: 4, borderRadius: 2, backgroundColor: colors.reserve },
  todayOn: { backgroundColor: colors.onInk },
  month: { position: "absolute", bottom: -2 },
  half: { gap: 6 },
  end: { textAlign: "right" },
  slot: { width: "20%", paddingHorizontal: 3 },
  pill: { minHeight: 42, borderRadius: 21, paddingHorizontal: space.xs },
});

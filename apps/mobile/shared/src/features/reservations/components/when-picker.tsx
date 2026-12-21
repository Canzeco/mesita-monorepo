import { useState } from "react";
import { StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { slotParts } from "@/lib/clock";
import { useT } from "@/lib/i18n/useT";
import { radius, space } from "@/theme";

import { openSlots, resolveSlot, type DateOption, type WeeklyHours } from "../slots";
import { Box } from "./box";
import { Choice } from "./choice";
import { SideRow } from "./side-row";

const DAY = 54;
const TIME = 72;
const TIME_LONG = 96;

/** THE DAY AND THE TIME, for a new table and for a moved one: one sideways
 *  row of every bookable day of the month ahead, then one of the times still
 *  open that day, in clock order (MESITA-7256). */
export function WhenPicker({ options, hours, tz, date, time, onPick }: {
  options: readonly DateOption[];
  hours: WeeklyHours | null;
  tz: string | null | undefined;
  date: string;
  time: string;
  onPick: (next: { date: string; time: string }) => void;
}) {
  const t = useT();
  const [seen, setSeen] = useState(0);
  const times = openSlots(date, hours, tz);
  // AM or PM is said once, by the title; a day with both says it on each time.
  const halves = [...new Set(times.map((slot) => slotParts(slot.time)[1]))];
  const both = halves.length > 1;
  return (
    <>
      <Box title={t("bookings.reserve.date")} aside={options[seen]?.monthYear}>
        <SideRow width={DAY} count={options.length} on={options.findIndex((day) => day.iso === date)} onSee={setSeen}>
          {options.map((day) => {
            const on = date === day.iso;
            return (
              <Choice
                key={day.iso}
                role="heading"
                over={day.weekday}
                label={String(day.day)}
                spoken={`${day.weekday} ${day.day} ${day.month}${day.disabled ? ", no times" : ""}`}
                on={on}
                dead={day.disabled}
                onPress={() => onPick({ date: day.iso, time: resolveSlot(day.iso, time || null, hours, tz) ?? "" })}
                style={styles.day}
              >
                <Text role="meta" tone={on ? "onButtonMain" : "muted"}>{day.month}</Text>
              </Choice>
            );
          })}
        </SideRow>
      </Box>
      <Box title={t("bookings.reserve.time")} aside={both ? null : halves[0]} line={times.length === 0 ? t("bookings.reserve.noTimes") : null}>
        {times.length > 0 ? (
          <SideRow width={both ? TIME_LONG : TIME} count={times.length} on={times.findIndex((slot) => slot.time === time)}>
            {times.map((slot) => {
              const parts = slotParts(slot.time);
              const whole = parts.join(" ").trim();
              return <Choice key={slot.time} label={both ? whole : parts[0]} spoken={whole} on={time === slot.time} onPress={() => onPick({ date, time: slot.time })} style={[styles.time, both && styles.long]} />;
            })}
          </SideRow>
        ) : null}
      </Box>
    </>
  );
}

const styles = StyleSheet.create({
  day: { width: DAY, minHeight: 76, gap: 2, paddingVertical: space.sm, borderRadius: radius.xl },
  time: { width: TIME, minHeight: 46, borderRadius: radius.full },
  long: { width: TIME_LONG },
});

import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { placeDateIso, placeInstantIso } from "@/generated/shared/lib/place-time";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import type { Reservation, ReservationAlternative } from "../api";
import { timeLine, weekdayLine, whenLine } from "../when";

/** An offered time in words: "8:00 PM", with its day when it is another one. */
export function offerLabel(row: Reservation, alt: ReservationAlternative): string {
  const booked = placeDateIso(0, row.timezone, Date.parse(row.when));
  const iso = placeInstantIso(alt.date ?? booked, alt.time, row.timezone);
  return (alt.date && alt.date !== booked ? whenLine(iso, row.timezone) : timeLine(iso, row.timezone)) || alt.time;
}

/** Pick an offered time (MESITA-5385): a place that could not take the asked
 *  one offered these. The button under the page takes the one picked. */
export function OfferedTimes({
  row,
  offers,
  picked,
  deadline,
  now,
  busy,
  onPick,
}: {
  row: Reservation;
  offers: readonly ReservationAlternative[];
  picked: ReservationAlternative;
  /** When the offer ends. */
  deadline: string | null;
  now: number;
  busy: boolean;
  onPick: (alt: ReservationAlternative) => void;
}) {
  const t = useT();
  const time = timeLine(deadline, row.timezone);
  const weekday = deadline ? weekdayLine(deadline, row.timezone, now) : null;
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text role="payLine" accessibilityRole="header">{t("bookings.look.pickTime")}</Text>
        {time ? <Text role="small" tone="muted">{weekday ? t("bookings.look.answerBeforeDay", { time, day: weekday }) : t("bookings.look.answerBefore", { time })}</Text> : null}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("bookings.look.pickTime")}>
        {offers.map((alt) => {
          const on = alt === picked;
          const label = offerLabel(row, alt);
          // A note that only repeats the hour says nothing.
          const note = alt.note && !alt.note.startsWith(alt.time) ? alt.note : null;
          return (
            <Pressable
              key={`${alt.date ?? ""}-${alt.time}-${alt.note ?? ""}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: busy }}
              accessibilityLabel={[label, note].filter(Boolean).join(", ")}
              disabled={busy}
              onPress={() => onPick(alt)}
              style={({ pressed }) => [styles.time, pressed && pressedStyle]}
            >
              <View style={[styles.dot, on && styles.on]} />
              <Text role="payLine">{label}</Text>
              {note ? <Text role="small" tone="muted" style={styles.note}>{note}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  head: { gap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.md },
  time: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  dot: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.ringRest },
  on: { borderWidth: 7, borderColor: colors.ink },
  note: { flex: 1 },
});

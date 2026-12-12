import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { placeDateIso, placeInstantIso } from "@/generated/shared/lib/place-time";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import type { Reservation, ReservationAlternative } from "../api";
import { timeLine, whenLine } from "../when";

/** An offered time in words: "20:00", with its day when it is another one. */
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
  busy,
  onPick,
}: {
  row: Reservation;
  offers: readonly ReservationAlternative[];
  picked: ReservationAlternative;
  /** "Fri Nov 13 · 20:45": when the offer ends. */
  deadline: string | null;
  busy: boolean;
  onPick: (alt: ReservationAlternative) => void;
}) {
  const t = useT();
  return (
    <View style={styles.box}>
      <Text role="payLine" accessibilityRole="header">{t("bookings.look.pickTime")}</Text>
      {deadline ? <Text role="small" tone="muted">{t("bookings.look.answerBefore", { when: deadline })}</Text> : null}
      <View style={styles.times} accessibilityRole="radiogroup" accessibilityLabel={t("bookings.look.pickTime")}>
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
              style={({ pressed }) => [styles.time, on && styles.on, pressed && pressedStyle]}
            >
              <Text role="payLine" tone={on ? "onInk" : "ink"} style={styles.word}>{label}</Text>
              {note ? <Text role="small" tone={on ? "onInk" : "muted"} style={styles.word}>{note}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.sm, backgroundColor: colors.paper, padding: space.lg, gap: space.sm },
  times: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  time: { flexGrow: 1, flexBasis: "45%", minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.ringRest, backgroundColor: colors.paper },
  on: { backgroundColor: colors.payBill, borderColor: colors.payBill },
  word: { textAlign: "center" },
});

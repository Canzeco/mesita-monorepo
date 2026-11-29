import { useQuery } from "@tanstack/react-query";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, text } from "@/theme";

import { listReservations } from "../api";
import { halvesOf, ReservationRows, useNow, type ReservationHalf } from "./halves";

export function ReservationsScreen({ onOpen, onFind, onCalendar, half, onHalf }: { onOpen: (id: string) => void; onFind?: () => void; onCalendar?: () => void; half: ReservationHalf; onHalf: (half: ReservationHalf) => void }) {
  const query = useQuery({ queryKey: ["reservations"], queryFn: ({ signal }) => listReservations(signal) });
  const copy = useErrorCopy(query.error);
  const now = useNow();
  return (
    <View style={styles.fill}>
      <BookingsHeader />
      <BookingsBar half={query.isPending ? null : half} onPick={onHalf} onCalendar={onCalendar} />
      {query.isPending ? (
        <Skeleton style={styles.fill} />
      ) : query.isError ? (
        <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />
      ) : (
        <ReservationRows
          rows={halvesOf(query.data, now)[half]}
          empty={half === "past" ? "No past reservations" : "No upcoming reservations"}
          action={half === "upcoming" && onFind ? { label: "Find a place", onPress: onFind } : undefined}
          onOpen={onOpen}
        />
      )}
    </View>
  );
}

/** Home's band (Pato, 2026-11-29, MESITA-5195: "mesita logo at the left.
 *  reservations word at the right in the header"): the wordmark, and the
 *  page's word where Home's location box sits. The web's BookingsHeader. */
function BookingsHeader() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Text role="wordmark">Mesita</Text>
        <Text role="heading" accessibilityRole="header" style={styles.word}>
          Reservations
        </Text>
      </View>
    </View>
  );
}

const SEGMENTS: readonly { key: ReservationHalf; label: string; icon: IconName }[] = [
  { key: "upcoming", label: "Upcoming", icon: "clock" },
  { key: "past", label: "Past", icon: "history" },
];

/** Home's small bar (Pato, MESITA-5195: "make buttons smaller as in home ·
 *  Upcoming, Past, Calendar"): LensBar's 36px rounded boxes, the chosen one
 *  ink. Calendar is the shortcut that sat top right. `half` null: loading,
 *  nothing chosen. Calendar first, Upcoming a clock (MESITA-5196). The
 *  web's BookingsBar. */
function BookingsBar({ half, onPick, onCalendar }: { half: ReservationHalf | null; onPick: (half: ReservationHalf) => void; onCalendar?: () => void }) {
  const segment = (key: string, label: string, icon: IconName, on: boolean, onPress?: () => void, tab = true) => (
    <Pressable
      key={key}
      accessibilityRole={tab ? "tab" : "button"}
      accessibilityLabel={label}
      accessibilityState={tab ? { selected: on } : undefined}
      onPress={onPress}
      testID={`bookings-${key}`}
      style={({ pressed }) => [styles.segment, on ? styles.on : styles.off, pressed && styles.pressed]}
    >
      <Icon name={icon} size={18} strokeWidth={2.25} color={on ? colors.onInk : colors.muted} />
      <Text role="label" tone={on ? "onInk" : "muted"} numberOfLines={1} style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {onCalendar ? segment("calendar", "Calendar", "calendar-days", false, onCalendar, false) : null}
      {SEGMENTS.map((s) => segment(s.key, s.label, s.icon, half === s.key, () => onPick(s.key)))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  row: { height: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 16 },
  // The web's text-xl semibold.
  word: { marginLeft: "auto", ...text.xl },
  bar: { flexDirection: "row", gap: 8, padding: 8, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  segment: {
    flex: 1,
    height: 36,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  off: { backgroundColor: colors.paper, borderColor: colors.border },
  label: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});

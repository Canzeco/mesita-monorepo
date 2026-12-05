import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, text } from "@/theme";

import { listReservations } from "../api";
import { halvesOf, ReservationRows, useNow, type ReservationHalf } from "./halves";
import { HEADER_HEIGHT } from "@/components/header";

/** Bookings' three tabs. Calendar is a tab like Upcoming and Past (Pato,
 *  2026-11-29, MESITA-5201: "for calendar don't create an extra page"):
 *  its rows show in Bookings' body, under the same band and bar. The route
 *  hands them in as `calendar` (settings comes later in FEATURES). */
export type BookingsTab = ReservationHalf | "calendar";

export function ReservationsScreen({ onOpen, onFind, half, onHalf, calendar }: { onOpen: (id: string) => void; onFind?: () => void; half: BookingsTab; onHalf: (half: BookingsTab) => void; calendar: ReactNode }) {
  // Live: useReservationsLive (root layout) reads it again on a reservation event.
  const t = useT();
  const query = useQuery({ queryKey: ["reservations"], queryFn: ({ signal }) => listReservations(signal) });
  const copy = useErrorCopy(query.error);
  const now = useNow();
  return (
    <View style={styles.fill}>
      <BookingsHeader />
      <BookingsBar half={half === "calendar" || !query.isPending ? half : null} onPick={onHalf} />
      {half === "calendar" ? (
        calendar
      ) : query.isPending ? (
        <Skeleton style={styles.fill} />
      ) : query.isError ? (
        <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />
      ) : (
        <ReservationRows
          rows={halvesOf(query.data, now)[half]}
          empty={half === "past" ? t("bookings.list.emptyPast") : t("bookings.list.emptyUpcoming")}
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

const SEGMENTS: readonly { key: BookingsTab; label: string; icon: IconName }[] = [
  { key: "calendar", label: "Calendar", icon: "calendar-days" },
  { key: "upcoming", label: "Upcoming", icon: "clock" },
  { key: "past", label: "Past", icon: "history" },
];

/** Home's small bar (Pato, MESITA-5195: "make buttons smaller as in home ·
 *  Upcoming, Past, Calendar"): LensBar's 36px rounded boxes, the chosen one
 *  ink. Calendar first, Upcoming a clock (MESITA-5196); Calendar a tab like
 *  the others, not a pushed page (MESITA-5201). `half` null: loading,
 *  nothing chosen. The web's BookingsBar. */
function BookingsBar({ half, onPick }: { half: BookingsTab | null; onPick: (half: BookingsTab) => void }) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {SEGMENTS.map((s) => {
        const on = half === s.key;
        return (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityLabel={s.label}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(s.key)}
            testID={`bookings-${s.key}`}
            style={({ pressed }) => [styles.segment, on ? styles.on : styles.off, pressed && styles.pressed]}
          >
            <Icon name={s.icon} size={18} strokeWidth={2.25} color={on ? colors.onInk : colors.muted} />
            <Text role="label" tone={on ? "onInk" : "muted"} numberOfLines={1} style={styles.label}>
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  row: { height: HEADER_HEIGHT, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 16 },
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

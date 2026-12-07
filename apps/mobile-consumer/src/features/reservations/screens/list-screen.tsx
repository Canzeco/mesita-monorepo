import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, text } from "@/theme";

import type { Reservation } from "../api";
import { RESERVATIONS_PAGE, useReservationHalf } from "../queries";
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
  // TWO READS (the web's MeLists useReservations): the newest
  // RESERVATIONS_PAGE upcoming and the newest RESERVATIONS_PAGE past; each
  // row is then filed by its own status (halvesOf).
  const up = useReservationHalf("upcoming", half !== "calendar");
  const down = useReservationHalf("past", half !== "calendar");
  const pending = up.isPending || down.isPending;
  const failed = up.isError || down.isError;
  const copy = useErrorCopy(up.error ?? down.error);
  const now = useNow();
  // Rows shown at first, and added per Load more (MESITA-4595), per half.
  const [shown, setShown] = useState<Record<ReservationHalf, number>>({ upcoming: PAGE, past: PAGE });
  const which: ReservationHalf = half === "past" ? "past" : "upcoming";
  const list = halvesOf(mergeRows(up.data ?? [], down.data ?? []), now)[which];
  // THE CAP, SAID: a read that came back full may leave older ones unread.
  const full = ((which === "past" ? down.data : up.data)?.length ?? 0) >= RESERVATIONS_PAGE;
  return (
    <View style={styles.fill}>
      <BookingsHeader />
      <BookingsBar half={half === "calendar" || !pending ? half : null} onPick={onHalf} />
      {half === "calendar" ? (
        calendar
      ) : pending ? (
        <Skeleton style={styles.fill} />
      ) : failed ? (
        <ErrorState
          message={copy.message}
          offline={copy.offline}
          onRetry={() => {
            void up.refetch();
            void down.refetch();
          }}
        />
      ) : (
        <ReservationRows
          rows={list.slice(0, shown[which])}
          note={full ? t("bookings.list.latestOnly", { n: RESERVATIONS_PAGE }) : null}
          onMore={list.length > shown[which] ? () => setShown((s) => ({ ...s, [which]: s[which] + PAGE })) : undefined}
          empty={half === "past" ? t("bookings.list.emptyPast") : t("bookings.list.emptyUpcoming")}
          action={half === "upcoming" && onFind ? { label: "Find a place", onPress: onFind } : undefined}
          onOpen={onOpen}
        />
      )}
    </View>
  );
}

/** Rows a list shows at first, and adds per Load more. */
const PAGE = 10;

/** Both reads as one list, a row in both only once. */
function mergeRows(a: Reservation[], b: Reservation[]): Reservation[] {
  const byId = new Map<string, Reservation>();
  for (const row of [...a, ...b]) if (!byId.has(row.id)) byId.set(row.id, row);
  return [...byId.values()];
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

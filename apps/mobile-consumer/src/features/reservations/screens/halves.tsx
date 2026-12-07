import { useCallback, useEffect, useState } from "react";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/status-box";
import type { CatalogTicketStatus } from "@/lib/ticket-status";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import type { Reservation } from "../api";
import { isOver, reservationStatus } from "../status";
import { whenLine } from "../when";

/** The row's one status (MESITA-5282). */
export function statusOf(row: Reservation, nowMs: number): CatalogTicketStatus<"reservation"> {
  return reservationStatus(row, nowMs);
}

export function lineOf(row: Reservation, t: ReturnType<typeof useT>): string {
  const people = row.party == null ? "" : t("bookings.list.people", { count: row.party });
  return [people, row.reference ? `#${row.reference}` : ""].filter(Boolean).join(" · ");
}

export type ReservationHalf = "upcoming" | "past";

export function halvesOf(rows: Reservation[], nowMs: number): Record<ReservationHalf, Reservation[]> {
  const upcoming: Reservation[] = [];
  const past: Reservation[] = [];
  for (const row of rows) {
    // The half follows the row's own status (MESITA-5315): Upcoming until the
    // catalog says nothing more happens to it (its `final` flag, the web's
    // isOver; MESITA-5580), never by its colour. A confirmed table stays
    // Upcoming and "Confirmed" through the 4-hour grace and moves to Past as
    // "Completed": the row and its page never disagree.
    (isOver(statusOf(row, nowMs).key) ? past : upcoming).push(row);
  }
  upcoming.sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
  past.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  return { upcoming, past };
}

export function ReservationRows({
  rows,
  empty,
  action,
  onOpen,
  note = null,
  onMore,
}: {
  rows: Reservation[];
  empty: string;
  action?: { label: string; onPress: () => void };
  onOpen: (id: string) => void;
  /** "Showing your latest 100 reservations." when the read hit its cap. */
  note?: string | null;
  /** Load more: ten more of the rows already read. */
  onMore?: () => void;
}) {
  const t = useT();
  const nowMs = useNow();
  if (rows.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text role="body">{empty}</Text>
        {action ? (
          <Pressable accessibilityRole="button" onPress={action.onPress}>
            <Text role="label">{action.label}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    );
  }
  // NEXT UP (MESITA-5112, the web's ActivityRow/MeLists: `key === upcoming[0]?.key`):
  // the soonest upcoming reservation alone wears this green caption; a Past
  // list, passed only through its own half so it never gets one.
  const nextUpId = rows.find((row) => !isOver(statusOf(row, nowMs).key))?.id ?? null;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      {rows.map((row) => {
        const status = statusOf(row, nowMs);
        const dim = isOver(status.key);
        return (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={[row.placeName || "Place", whenLine(row.when, row.timezone), status.label].join(", ")}
            onPress={() => onOpen(row.id)}
            style={styles.row}
          >
            {row.placePhoto ? <Image source={row.placePhoto} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
            <View style={styles.words}>
              {row.id === nextUpId ? <Text role="caption" tone="good">Next up</Text> : null}
              <Text role="label" tone={dim ? "muted" : "ink"}>{row.placeName || "Place"}</Text>
              <Text role="body">{whenLine(row.when, row.timezone)}</Text>
              {lineOf(row, t) ? <Text role="small" tone="muted">{lineOf(row, t)}</Text> : null}
            </View>
            {/* ONE STATUS BOX AT THE RIGHT (MESITA-5282). */}
            <StatusBox status={status} />
          </Pressable>
        );
      })}
      {/* Load more lives under the list (MESITA-4595). */}
      {onMore ? (
        <Pressable accessibilityRole="button" onPress={onMore} style={({ pressed }) => [styles.more, pressed && pressedStyle]}>
          <Text role="label">Load more</Text>
        </Pressable>
      ) : null}
      {/* THE CAP, SAID: never a silent cut. */}
      {note ? <Text role="small" tone="muted" style={styles.note}>{note}</Text> : null}
    </ScrollView>
  );
}

/** How often an open Bookings screen reads the clock again. */
const NOW_TICK_MS = 60_000;

/** THE CLOCK THE BOOKINGS JUDGE BY (MESITA-5994): read when the screen gains
 *  focus, when the app comes back to the front, and every minute while it is
 *  open, so a table that passed while the tab sat open moves to Past and
 *  loses its Cancel without a restart. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  const tick = useCallback(() => setNow(Date.now()), []);
  useFocusEffect(tick);
  useEffect(() => {
    const id = setInterval(tick, NOW_TICK_MS);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(id);
      app.remove();
    };
  }, [tick]);
  return now;
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md },
  row: { flexDirection: "row", gap: space.md, paddingVertical: space.sm, alignItems: "center" },
  photo: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
  more: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  note: { textAlign: "center" },
});

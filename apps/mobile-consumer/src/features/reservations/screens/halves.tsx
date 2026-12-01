import { useState } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import type { Reservation } from "../api";
import { reservationStatus } from "../status";
import { whenLine } from "../when";

/** The row's one status (MESITA-5282). */
export function statusOf(row: Reservation, nowMs: number): TicketStatus {
  return reservationStatus(row, nowMs);
}

export function lineOf(row: Reservation): string {
  const people = row.party == null ? "" : `${row.party} ${row.party === 1 ? "person" : "people"}`;
  return [people, row.reference ? `#${row.reference}` : ""].filter(Boolean).join(" · ");
}

export type ReservationHalf = "upcoming" | "past";

export function halvesOf(rows: Reservation[], nowMs: number): Record<ReservationHalf, Reservation[]> {
  const upcoming: Reservation[] = [];
  const past: Reservation[] = [];
  for (const row of rows) {
    // The server's words are pending and confirmed; "created" and "booking"
    // were the web's own and never came here (MESITA-5282). The half follows
    // the row's own status, so a confirmed table stays Upcoming and
    // "Confirmed" through the 4-hour grace and moves to Past as "Passed"
    // (MESITA-5315): the row and its page never disagree.
    const live = row.state === "pending" || row.state === "confirmed";
    (live && statusOf(row, nowMs).tone !== "grey" ? upcoming : past).push(row);
  }
  upcoming.sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
  past.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  return { upcoming, past };
}

export function ReservationRows({ rows, empty, action, onOpen }: { rows: Reservation[]; empty: string; action?: { label: string; onPress: () => void }; onOpen: (id: string) => void }) {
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
  const nextUpId = rows.find((row) => row.state === "pending" || row.state === "confirmed")?.id ?? null;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      {rows.map((row) => {
        const status = statusOf(row, nowMs);
        const dim = status.tone === "grey";
        return (
          <Pressable key={row.id} onPress={() => onOpen(row.id)} style={styles.row}>
            {row.placePhoto ? <Image source={row.placePhoto} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
            <View style={styles.words}>
              {row.id === nextUpId ? <Text role="caption" tone="good">Next up</Text> : null}
              <Text role="label" tone={dim ? "muted" : "ink"}>{row.placeName || "Place"}</Text>
              <Text role="body">{whenLine(row.when, row.timezone)}</Text>
              {lineOf(row) ? <Text role="small" tone="muted">{lineOf(row)}</Text> : null}
            </View>
            {/* ONE STATUS BOX AT THE RIGHT (MESITA-5282). */}
            <StatusBox status={status} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md },
  row: { flexDirection: "row", gap: space.md, paddingVertical: space.sm, alignItems: "center" },
  photo: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
});

import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { WEEK_HEAD, type Reservation } from "@/features/reservations";
import { placeDateIso } from "@/generated/shared/lib/place-time";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import type { TicketRow } from "../ticket-rows";
import { TicketList } from "./ticket-list";

/** "2026-12-24": the table's day on the place's own clock. */
function dayOf(row: TicketRow): string | null {
  const r = row.from as Reservation;
  const at = Date.parse(r.when);
  return Number.isNaN(at) ? null : placeDateIso(0, r.timezone, at);
}

const pad = (n: number) => String(n).padStart(2, "0");
const words = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(guestTag(), { ...o, timeZone: "UTC" });

/** RESERVATIONS › CALENDAR (Pato, MESITA-7234): one month, a dot under every
 *  day with a table (ink while it is ahead, grey once it is over), and the
 *  chosen day's tables under it. It opens on the next table's day, else
 *  today. */
export function ReservationMonth({ rows, onOpen }: { rows: TicketRow[]; onOpen: (row: TicketRow) => void }) {
  const t = useT();
  const today = placeDateIso(0, null);
  const days = new Map<string, TicketRow[]>();
  for (const row of rows) {
    const iso = dayOf(row);
    if (iso) days.set(iso, [...(days.get(iso) ?? []), row]);
  }
  const [chosen, setChosen] = useState(() => [...days].filter(([, held]) => held.some((r) => r.open)).map(([iso]) => iso).sort()[0] ?? today);
  const [month, setMonth] = useState(chosen.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const move = (by: number) => {
    const to = new Date(Date.UTC(y, m - 1 + by, 1));
    setMonth(`${to.getUTCFullYear()}-${pad(to.getUTCMonth() + 1)}`);
  };
  const held = days.get(chosen) ?? [];
  return (
    <View>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("bookings.month.before")} onPress={() => move(-1)} style={({ pressed }) => [styles.turn, pressed && pressedStyle]}>
          <Icon name="chevron-left" size={20} strokeWidth={2.25} />
        </Pressable>
        <Text role="payLine" accessibilityRole="header">{words(`${month}-01`, { month: "long", year: "numeric" })}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t("bookings.month.after")} onPress={() => move(1)} style={({ pressed }) => [styles.turn, pressed && pressedStyle]}>
          <Icon name="chevron-right" size={20} strokeWidth={2.25} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {WEEK_HEAD.map((d) => (
          <View key={d} style={styles.cell} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text role="caption" tone="muted">{d}</Text>
          </View>
        ))}
        {Array.from({ length: blanks }, (_, i) => <View key={`blank-${i}`} style={styles.cell} />)}
        {Array.from({ length }, (_, i) => {
          const iso = `${month}-${pad(i + 1)}`;
          const on = iso === chosen;
          const here = days.get(iso);
          return (
            <View key={iso} style={styles.cell}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={[words(iso, { weekday: "long", month: "long", day: "numeric" }), here && t("bookings.month.tables", { count: here.length })].filter(Boolean).join(", ")}
                onPress={() => setChosen(iso)}
                style={({ pressed }) => [styles.day, iso === today && styles.today, on && styles.on, pressed && pressedStyle]}
              >
                <Text role={here ? "strong" : "body"} tone={on ? "onInk" : here ? "ink" : "muted"}>{String(i + 1)}</Text>
                {here ? <View style={[styles.dot, !here.some((r) => r.open) && styles.over, on && styles.dotOn]} /> : null}
              </Pressable>
            </View>
          );
        })}
      </View>
      <View style={styles.chosen}>
        <Text role="label" tone="muted" accessibilityRole="header">{words(chosen, { weekday: "long", month: "long", day: "numeric" })}</Text>
        {held.length === 0 ? <Text role="small" tone="muted">{t("bookings.month.none")}</Text> : null}
      </View>
      {held.length > 0 ? <TicketList rows={held} onOpen={onOpen} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.sm, paddingTop: space.sm },
  turn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: space.sm, rowGap: 4 },
  cell: { width: "14.2857%", alignItems: "center" },
  day: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  today: { borderWidth: 1, borderColor: colors.border },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  dot: { position: "absolute", bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: colors.ink },
  over: { backgroundColor: colors.muted },
  dotOn: { backgroundColor: colors.onInk },
  chosen: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.xs },
});

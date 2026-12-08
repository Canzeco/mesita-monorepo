import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { getPlaceDetail } from "@/features/place";
import { placeDateTime, placeInstantIso } from "@/generated/shared/lib/place-time";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, maxFontSizeMultiplier, space, type } from "@/theme";

import { rescheduleChanges, updateReservation } from "../api";
import { canRescheduleNow } from "../notes";
import { reservationKeys, useReservation } from "../queries";
import { MAX_PARTY } from "../party";
import { buildDateOptions, openSlots, parseHoursTable, resolveSlot, WEEK_HEAD } from "../slots";
import { whenLine } from "../when";

/** Move a table. It stays until the place says yes. */
export function RescheduleScreen({ id, onDone }: { id: string; onDone: () => void }) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const [picked, setPicked] = useState<{ date: string; time: string; party: string; notes: string } | null>(null);
  // A catalog key (MESITA-5833), read on screen.
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const query = useReservation(id);
  const copy = useErrorCopy(query.error);
  const row = query.data ?? null;
  const detail = useQuery({
    queryKey: ["place-detail", row?.placeId ?? ""],
    queryFn: ({ signal }) => getPlaceDetail(row?.placeId ?? "", signal),
    enabled: Boolean(row?.placeId),
  });
  const hours = useMemo(() => parseHoursTable(detail.data?.hours_table), [detail.data]);
  const tz = detail.data?.timezone;
  const options = useMemo(() => buildDateOptions(hours, tz), [hours, tz]);
  const held = row && !(row.placeId && detail.isPending) ? placeDateTime(row.when, tz) : null;
  const seededDate = held && options.some((day) => day.iso === held.date && !day.disabled)
    ? held.date
    : (options.find((day) => !day.disabled)?.iso ?? held?.date ?? "");
  const seededTime = resolveSlot(seededDate, held?.time ?? null, hours, tz) ?? held?.time ?? "";
  const date = picked?.date ?? seededDate;
  const time = picked?.time ?? seededTime;
  const party = picked?.party ?? (row?.party ? String(row.party) : "2");
  // The note moves with the table (the web's chooseReschedule, MESITA-6292):
  // seeded from the booking, sent only when it changed.
  const notes = picked?.notes ?? row?.notes ?? "";
  const choose = (next: Partial<{ date: string; time: string; party: string; notes: string }>) =>
    setPicked({ date, time, party, notes, ...next });
  // ONE GRID (MESITA-5378, the web's: "don't separate hours in lunch and
  // dinner"), in clock order.
  const times = openSlots(date, hours, tz);

  const send = async () => {
    setError(null);
    const size = Number(party);
    if (!date || !time || !Number.isInteger(size)) {
      setError("bookings.reschedule.needWhen");
      return;
    }
    // ONLY WHAT CHANGED (the web's rescheduleChanges): an untouched table
    // sends nothing, and the button waits.
    const changes = row ? rescheduleChanges({ reservedAt: row.when, party: row.party, notes: row.notes }, { reservedAt: placeInstantIso(date, time, tz), party: size, notes }) : null;
    if (!changes) return;
    setBusy(true);
    try {
      await updateReservation(id, changes);
      toast(t("bookings.reschedule.sent"));
      await queryClient.invalidateQueries({ queryKey: reservationKeys.all });
      onDone();
    } catch {
      setError("bookings.reschedule.failed");
      setBusy(false);
    }
  };

  if (query.isPending || (row?.placeId && detail.isPending)) return <Skeleton style={styles.fill} />;
  if (query.isError && !query.data) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  if (!row || !canRescheduleNow(row, now)) {
    return (
      <View style={styles.missing}>
        <Text role="body" tone="muted">{t("bookings.reschedule.cantMove")}</Text>
      </View>
    );
  }
  // In the guest's language (MESITA-5954): "Pedir 2 personas a las 20:00".
  const size = Number(party);
  const label = busy
    ? t("bookings.reschedule.updating")
    : !time
      ? t("bookings.reserve.noTimesLeft")
      : t("bookings.reschedule.askFor", { party: t("bookings.reserve.party", { count: size }), time });
  const place = row.placeName || t("bookings.reserve.thePlace");
  const unchanged = !time || rescheduleChanges({ reservedAt: row.when, party: row.party, notes: row.notes }, { reservedAt: date && time ? placeInstantIso(date, time, tz) : null, party: size, notes }) === null;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text role="title">{t("bookings.reschedule.title")}</Text>
      <Text role="small" tone="muted">{t("bookings.reschedule.now", { place, when: whenLine(row.when, tz ?? row.timezone) })}</Text>
      <Text role="body" tone="muted">{t("bookings.reschedule.explain", { place })}</Text>
      {/* A MONTH CALENDAR (MESITA-5378, the web's: Pato, 2026-12-01, "A · Month"):
          every bookable day under a Monday to Sunday head line, each in its
          weekday's column. Today wears a dot; the first of the next month
          says its month. One week and a "More dates" button before. */}
      <View style={styles.heading}>
        <Text role="label">{t("bookings.reserve.date")}</Text>
        <Text role="body" tone="muted">{options[0]?.monthYear ?? ""}</Text>
      </View>
      <View style={styles.days} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEK_HEAD.map((d) => (
          <View key={d} style={styles.cell}>
            <Text role="body" tone="muted" style={styles.weekday}>{d}</Text>
          </View>
        ))}
      </View>
      <View style={styles.days}>
        {Array.from({ length: options[0]?.column ?? 0 }, (_, i) => <View key={`blank-${i}`} style={styles.cell} />)}
        {options.map((day, index) => {
          const on = date === day.iso;
          const month = index > 0 && day.day === 1 ? day.month : null;
          return (
            <View key={day.iso} style={styles.cell}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: day.disabled }}
                accessibilityLabel={`${day.weekday} ${day.day} ${day.month}${day.disabled ? ", no times" : ""}`}
                disabled={day.disabled}
                onPress={() => choose({ date: day.iso, time: resolveSlot(day.iso, time || null, hours, tz) ?? "" })}
                style={[styles.day, on && styles.on, day.disabled && styles.dead]}
              >
                {month ? <Text role="caption" tone={on ? "onInk" : "muted"}>{month}</Text> : null}
                <Text role="strong" tone={on ? "onInk" : "ink"}>{String(day.day)}</Text>
                {index === 0 ? <View style={[styles.today, on && styles.todayOn]} /> : null}
              </Pressable>
            </View>
          );
        })}
      </View>
      <Text role="label">{t("bookings.reserve.time")}</Text>
      {times.length === 0 ? (
        <Text role="body" tone="muted">{t("bookings.reserve.noTimes")}</Text>
      ) : (
        <View style={styles.pills}>
          {times.map((slot) => {
            const on = time === slot.time;
            return (
              <Pressable
                key={slot.time}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => choose({ time: slot.time })}
                style={[styles.pill, on && styles.on]}
              >
                <Text role="label" tone={on ? "onInk" : "ink"}>{slot.time}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={styles.heading}>
        <Text role="label">{t("bookings.reserve.people")}</Text>
        <View style={styles.stepper}>
          <Pressable accessibilityRole="button" accessibilityLabel="Fewer people" disabled={size <= 1} onPress={() => choose({ party: String(Math.max(1, size - 1)) })} style={styles.step}>
            <Text role="strong">−</Text>
          </Pressable>
          <Text role="strong">{String(size || party)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="More people" disabled={size >= MAX_PARTY} onPress={() => choose({ party: String(Math.min(MAX_PARTY, size + 1)) })} style={styles.step}>
            <Text role="strong">+</Text>
          </Pressable>
        </View>
      </View>
      <Text role="label">{t("bookings.reserve.note")}</Text>
      <TextInput
        value={notes}
        onChangeText={(next) => choose({ notes: next })}
        placeholder={t("bookings.reserve.notesPlaceholder")}
        placeholderTextColor={colors.muted}
        maxLength={500}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={styles.field}
      />
      {error ? <Text role="small" tone="danger">{t(error)}</Text> : null}
      <Button label={label} onPress={() => void send()} busy={busy} disabled={!date || !time || unchanged} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  missing: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.lg },
  page: { padding: space.lg, gap: space.sm },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // Seven equal columns (MESITA-5378): each cell is a seventh of the row and
  // pads its chip, so a day always sits under its weekday.
  days: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3 },
  cell: { width: "14.2857%", padding: 3 },
  weekday: { textAlign: "center" },
  day: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: colors.paper },
  today: { width: 4, height: 4, borderRadius: 2, marginTop: 2, backgroundColor: colors.ink },
  todayOn: { backgroundColor: colors.onInk },
  on: { backgroundColor: colors.ink },
  dead: { opacity: 0.4 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { width: "22%", minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: colors.paper },
  stepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  step: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: colors.paper },
  field: { letterSpacing: 0, height: 44, paddingHorizontal: space.md, borderRadius: 12, backgroundColor: colors.paper, color: colors.ink, ...type.body },
});

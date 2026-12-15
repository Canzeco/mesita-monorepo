import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { TaskFoot } from "@/components/task-foot";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { TicketPage } from "@/components/ticket-page";
import { getPlaceDetail } from "@/features/place";
import { placeDateTime, placeInstantIso } from "@/generated/shared/lib/place-time";
import { slotClock } from "@/lib/clock";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, space } from "@/theme";

import { rescheduleChanges, updateReservation } from "../api";
import { Box } from "../components/box";
import { PeoplePicker } from "../components/people-picker";
import { WhenPicker } from "../components/when-picker";
import { canRescheduleNow } from "../notes";
import { reservationKeys, useReservation } from "../queries";
import { buildDateOptions, parseHoursTable, resolveSlot } from "../slots";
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

  const title = t("bookings.reschedule.title");
  if (query.isPending || (row?.placeId && detail.isPending)) return <TicketPage title={title} onBack={onDone} whole><Skeleton style={styles.fill} /></TicketPage>;
  if (query.isError && !query.data) return <TicketPage title={title} onBack={onDone} whole><ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} /></TicketPage>;
  if (!row || !canRescheduleNow(row, now)) {
    return (
      <TicketPage title={title} onBack={onDone} whole>
        <View style={styles.missing}>
          <Text role="body" tone="muted">{t("bookings.reschedule.cantMove")}</Text>
        </View>
      </TicketPage>
    );
  }
  // In the guest's language (MESITA-5954): "Pedir 2 personas a las 20:00".
  const size = Number(party);
  const label = busy
    ? t("bookings.reschedule.updating")
    : !time
      ? t("bookings.reserve.noTimesLeft")
      : t("bookings.reschedule.askFor", { party: t("bookings.reserve.party", { count: size }), time: slotClock(time) });
  const place = row.placeName || t("bookings.reserve.thePlace");
  const unchanged = !time || rescheduleChanges({ reservedAt: row.when, party: row.party, notes: row.notes }, { reservedAt: date && time ? placeInstantIso(date, time, tz) : null, party: size, notes }) === null;
  return (
    <Screen
      header={<TaskHeader title={title} line={place} back={onDone} />}
      foot={
        <TaskFoot
          wrong={error ? t(error) : null}
          buttons={[{ label, kind: "reserve", busy, disabled: !date || !time || unchanged, onPress: () => void send() }]}
        />
      }
    >
      <Box title={t("bookings.reschedule.now", { when: whenLine(row.when, tz ?? row.timezone) })} line={t("bookings.reschedule.explain", { place })} />
      <WhenPicker options={options} hours={hours} tz={tz} date={date} time={time} onPick={choose} />
      <PeoplePicker party={size} notes={notes} maxNotes={500} onParty={(n) => choose({ party: String(n) })} onNotes={(next) => choose({ notes: next })} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  missing: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.lg },
});

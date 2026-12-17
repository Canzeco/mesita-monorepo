import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { ErrorState } from "@/components/error-state";
import { Screen } from "@/components/screen";
import { TaskFoot } from "@/components/task-foot";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { TicketPage } from "@/components/ticket-page";
import { getPlaceDetail } from "@/features/place";
import { placeDateTime, placeInstantIso } from "@/generated/shared/lib/place-time";
import { EdgeError } from "@/lib/edge";
import { slotClock } from "@/lib/clock";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale, useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { space } from "@/theme";

import { RESERVATION_LIMIT_CODE, RESERVATION_LIMIT_MESSAGE, rescheduleChanges, type ReserveWindow, updateReservation } from "../api";
import { Box } from "../components/box";
import { PeoplePicker } from "../components/people-picker";
import { WhenPicker } from "../components/when-picker";
import { WindowPicker } from "../components/window-picker";
import { canRescheduleNow } from "../notes";
import { PLAN_KEY, reservationKeys, useGuestPlan, useReservation } from "../queries";
import { blocked, resetDay } from "../reserve-plan";
import { buildDateOptions, parseHoursTable, resolveSlot } from "../slots";
import { whenLine } from "../when";

/** Move a table, asking all that Reserve asks (Pato, MESITA-7256): day, time,
 *  how flexible, people and the note. It stays until the place says yes. */
export function RescheduleScreen({ id, onDone }: { id: string; onDone: () => void }) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const [picked, setPicked] = useState<{ date: string; time: string; party: string; notes: string; window: ReserveWindow } | null>(null);
  // A catalog key (MESITA-5833), read on screen.
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const query = useReservation(id);
  const locale = useLocale();
  // None left this month: said before the guest picks anything (MESITA-7258).
  // A test reservation counts nothing; an unread plan blocks nothing.
  const plan = useGuestPlan().data ?? null;
  const noneLeft = blocked(plan) && plan?.test_call !== true;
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
  // The note moves with the table (the deleted web guest app's chooseReschedule, MESITA-6292):
  // seeded from the booking, sent only when it changed.
  const notes = picked?.notes ?? row?.notes ?? "";
  const window = picked?.window ?? row?.windowMinutes ?? 30;
  const choose = (next: Partial<{ date: string; time: string; party: string; notes: string; window: ReserveWindow }>) =>
    setPicked({ date, time, party, notes, window, ...next });

  const send = async () => {
    setError(null);
    const size = Number(party);
    if (!date || !time || !Number.isInteger(size)) {
      setError("bookings.reschedule.needWhen");
      return;
    }
    // ONLY WHAT CHANGED (the deleted web guest app's rescheduleChanges): an untouched table
    // sends nothing, and the button waits.
    const changes = row ? rescheduleChanges({ reservedAt: row.when, party: row.party, notes: row.notes, windowMinutes: row.windowMinutes, held: row.state === "confirmed" }, { reservedAt: placeInstantIso(date, time, tz), party: size, notes, windowMinutes: window }) : null;
    if (!changes) return;
    setBusy(true);
    try {
      await updateReservation(id, changes);
      toast(t("bookings.reschedule.sent"));
      void queryClient.invalidateQueries({ queryKey: PLAN_KEY });
      await queryClient.invalidateQueries({ queryKey: reservationKeys.all });
      onDone();
    } catch (err) {
      // A change counts as one of the month's reservations (MESITA-7258).
      setError(err instanceof EdgeError && err.code === RESERVATION_LIMIT_CODE ? RESERVATION_LIMIT_MESSAGE : "bookings.reschedule.failed");
      setBusy(false);
    }
  };

  const title = t("bookings.reschedule.title");
  if (query.isPending || (row?.placeId && detail.isPending)) return <TicketPage title={title} onBack={onDone} whole><PageLoading /></TicketPage>;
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
  const label = noneLeft && !busy
    ? t("bookings.reserve.noneLeftMonth")
    : busy
    ? t("bookings.reschedule.updating")
    : !time
      ? t("bookings.reserve.noTimesLeft")
      : t("bookings.reschedule.askFor", { party: t("bookings.reserve.party", { count: size }), time: slotClock(time) });
  const place = row.placeName || t("bookings.reserve.thePlace");
  const unchanged = !time || rescheduleChanges({ reservedAt: row.when, party: row.party, notes: row.notes, windowMinutes: row.windowMinutes, held: row.state === "confirmed" }, { reservedAt: date && time ? placeInstantIso(date, time, tz) : null, party: size, notes, windowMinutes: window }) === null;
  return (
    <Screen
      header={<TaskHeader title={title} line={place} back={onDone} />}
      foot={
        <TaskFoot
          wrong={noneLeft ? t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) }) : error ? t(error) : null}
          buttons={[{ label, kind: "reserve", busy, disabled: noneLeft || !date || !time || unchanged, onPress: () => void send() }]}
        />
      }
    >
      <Box title={t("bookings.reschedule.now", { when: whenLine(row.when, tz ?? row.timezone) })} line={t("bookings.reschedule.explain", { place })} />
      <WhenPicker options={options} hours={hours} tz={tz} date={date} time={time} onPick={choose} />
      {time ? <WindowPicker time={time} value={window} onChange={(next) => choose({ window: next })} /> : null}
      <PeoplePicker party={size} notes={notes} maxNotes={500} onParty={(n) => choose({ party: String(n) })} onNotes={(next) => choose({ notes: next })} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.lg },
});

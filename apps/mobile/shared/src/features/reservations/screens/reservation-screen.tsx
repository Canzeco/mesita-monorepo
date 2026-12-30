import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Happened } from "@/components/happened";
import { Sheet } from "@/components/sheet";
import type { FootButton } from "@/components/task-foot";
import { TaskHeader } from "@/components/task-header";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage, type TicketLink } from "@/components/ticket-page";
import { copy } from "@/lib/copied";
import { useCapabilities } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { ticketProgress } from "@/lib/ticket-progress";
import { space } from "@/theme";

import { answerReservationChange, cancelReservation, confirmReservation, type Reservation, type ReservationAlternative } from "../api";
import { CALENDARS_KEY, loadCalendars } from "../calendar";
import { TurnOnPush } from "../components/agent-calls";
import { AskedChange } from "../components/asked-change";
import { OfferedTimes, offerLabel } from "../components/offered-times";
import { awaitingPlace, canCancelNow, canRescheduleNow, changeWaits, referenceLabel, reservationEvents, reservationNote } from "../notes";
import { reservationKeys, useReservation } from "../queries";
import { isLive, isOver, reservationStatus } from "../status";
import { useNow } from "../use-now";
import { dayLine, timeLine, whenLine } from "../when";
import { KeepInCalendar } from "./keep-in-calendar";

type ReservationDoors = {
  onBack: () => void;
  onReschedule: () => void;
  /** View place: the place's own screen. */
  onPlace: (placeId: string) => void;
  /** False: this app has no page for the place, so neither its name nor Book again is a button. Left out: it always has. */
  opensPlace?: (placeId: string) => boolean;
  /** Book again: the place's Reserve screen. */
  onBookAgain: (placeId: string) => void;
  /** The guest's calendars: Integrations. */
  onCalendars: () => void;
};

/** THE RESERVATION TICKET (the Pay canvas, MESITA-6795), in the one design of
 *  every ticket: the header with its steps, the card with the table's time,
 *  what the place waits on, what happened and the next thing to do. */
export function ReservationScreen({ id, ...doors }: { id: string } & ReservationDoors) {
  const t = useT();
  // Its own read by id; live.ts reads it again on a reservation event, and it
  // polls every 10 s while the place has not answered and no channel is open.
  const query = useReservation(id);
  const copy = useErrorCopy(query.error);
  if (query.data) return <Ticket row={query.data} {...doors} />;
  return (
    <TicketPage title={t("bookings.label.reservation")} onBack={doors.onBack} whole>
      {query.isPending ? (
        <PageLoading />
      ) : query.isError ? (
        // A failed first read: nothing is known about it, so never "not found".
        <ErrorState title={t("bookings.detail.loadFailed")} message={t("bookings.list.checkConnection")} offline={copy.offline} onRetry={() => void query.refetch()} />
      ) : (
        <EmptyState icon="calendar-x" title={t("bookings.detail.notFoundTitle")} message={t("bookings.detail.notFoundLine")} action={{ label: t("tickets.backToTickets"), onPress: doors.onBack }} />
      )}
    </TicketPage>
  );
}

function Ticket({ row, onBack, onReschedule, onPlace, opensPlace = () => true, onBookAgain, onCalendars }: { row: Reservation } & ReservationDoors) {
  const t = useT();
  const client = useQueryClient();
  // MESITA-7724: Reservations off, the table stays and Book again goes.
  const reservationsOn = useCapabilities().reservations;
  const now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState<ReservationAlternative | null>(null);
  const [calendar, setCalendar] = useState(false);
  const status = reservationStatus(row, now);
  const phase = status.key;
  const time = timeLine(row.when, row.timezone);
  const place = row.placeName || t("bookings.detail.yourReservation");

  // The place offered other times while booking (MESITA-5385): taking one
  // confirms it on the spot, no call needed.
  const offers = phase === "pending" || phase === "calling" ? row.alternatives.filter((alt) => alt.time) : [];
  // A fresh read may hold the same offer as a new object, or not hold it.
  const picked = offers.find((alt) => alt.time === choice?.time && alt.date === choice?.date) ?? offers[0] ?? null;
  // A change the place asked for (MESITA-4073): the table stays as it is.
  const change = changeWaits(row, now);
  // Every guest hears in the app (MESITA-787, MESITA-7295).
  const unseen = row.state === "confirmed" && !row.guestConfirmedAt && !isOver(phase);
  const ahead = row.state === "confirmed" && isLive(row, now);
  const mayCancel = canCancelNow(row, now);
  const mayMove = canRescheduleNow(row, now);
  const calendars = useQuery({ queryKey: CALENDARS_KEY, queryFn: ({ signal }) => loadCalendars({}, signal), enabled: ahead });
  const kept = Object.values(calendars.data?.calendars ?? {}).some((feed) => feed.on && feed.last_read_at);

  const act = async (key: string, write: () => Promise<void>, done: string | null, failed: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await write();
      if (done) toast(t(done));
    } catch {
      toast(t(failed));
    } finally {
      // After a refusal too: the ticket may have moved meanwhile.
      await client.invalidateQueries({ queryKey: reservationKeys.all }).catch(() => undefined);
      setBusy(null);
    }
  };
  const take = (alt: ReservationAlternative) =>
    void act("take", () => confirmReservation(row.id, { ...(alt.date ? { newDate: alt.date } : {}), newTime: alt.time }), null, "bookings.detail.confirmFailedDot");
  const answer = (accept: boolean) =>
    void act(
      accept ? "accept" : "keep",
      () => answerReservationChange(row.id, accept),
      accept ? "bookings.detail.changeAccepted" : "bookings.detail.changeKept",
      accept ? "bookings.detail.acceptFailed" : "bookings.detail.declineFailed",
    );
  const drop = () => void act("cancel", () => cancelReservation(row.id), "bookings.actions.cancelled", "bookings.actions.cancelFailed");
  const askCancel = () =>
    Alert.alert(t("bookings.actions.cancelTitle"), t("bookings.actions.cancelBody", { place, when: whenLine(row.when, row.timezone) }), [
      { text: t("bookings.look.keepIt"), style: "cancel" },
      {
        text: t("bookings.look.yesCancel"),
        style: "destructive",
        onPress: drop,
      },
    ]);
  // Before the place answers, cancelling may only mean another time.
  const askLeave = () =>
    mayMove
      ? Alert.alert(t("bookings.actions.cancelTitle"), t("bookings.actions.cancelBody", { place, when: whenLine(row.when, row.timezone) }), [
          { text: t("bookings.look.askOther"), onPress: onReschedule },
          { text: t("bookings.look.yesCancel"), style: "destructive", onPress: drop },
          { text: t("bookings.look.keepIt"), style: "cancel" },
        ])
      : askCancel();
  const askChange = () =>
    Alert.alert(t("bookings.look.changeOrCancel"), undefined, [
      ...(mayMove ? [{ text: t("bookings.reschedule.title"), onPress: onReschedule }] : []),
      { text: t("bookings.look.cancelIt"), style: "destructive" as const, onPress: askCancel },
      { text: t("bookings.look.keepIt"), style: "cancel" as const },
    ]);

  const cancelButton: FootButton = { label: t("bookings.look.cancelIt"), kind: "line", busy: busy === "cancel", disabled: busy !== null, onPress: askCancel };
  const changeTime = row.changeReservedAt ? timeLine(row.changeReservedAt, row.timezone) : null;
  const buttons: FootButton[] = picked
    ? [
        { label: t("bookings.look.take", { time: offerLabel(row, picked) }), busy: busy === "take", disabled: busy !== null, onPress: () => take(picked) },
        ...(mayCancel ? [cancelButton] : []),
      ]
    : change
      ? [
          { label: changeTime && changeTime !== time ? t("bookings.look.acceptTime", { time: changeTime }) : t("bookings.look.accept"), busy: busy === "accept", disabled: busy !== null, onPress: () => answer(true) },
          { label: t("bookings.look.keepTime", { time }), kind: "line", busy: busy === "keep", disabled: busy !== null, onPress: () => answer(false) },
        ]
      : isOver(phase)
        ? row.placeId && reservationsOn && opensPlace(row.placeId)
          ? [{ label: t(phase === "declined" ? "bookings.look.tryTime" : phase === "expired" ? "tickets.look.tryAgain" : "bookings.look.bookAgain"), onPress: () => onBookAgain(row.placeId!) }]
          : []
        : phase === "confirmed"
          ? [
              ...(ahead && !kept ? [{ label: t("bookings.look.addCalendar"), onPress: () => setCalendar(true) }] : []),
              ...(mayCancel ? [{ ...cancelButton, label: t("bookings.look.changeOrCancel"), onPress: askChange }] : []),
            ]
          : mayCancel
            ? [{ ...cancelButton, onPress: askLeave }]
            : [];

  // Nothing else on the page says the news was read (MESITA-787).
  const links: TicketLink[] = [
    ...(unseen ? [{ label: t("bookings.look.sawIt"), onPress: () => void act("seen", () => confirmReservation(row.id), null, "bookings.detail.confirmFailedDot") }] : []),
  ];

  const note = reservationNote(row, now);
  const facts: TicketFact[] = [
    { label: t("bookings.look.day"), value: dayLine(row.when, row.timezone) },
    ...(row.party == null ? [] : [{ label: t("bookings.look.people"), value: String(row.party) }]),
    // Who to ask for at the door (MESITA-7256).
    ...(row.guestName && !isOver(phase) ? [{ label: t("bookings.reserve.under"), value: row.guestName }] : []),
    ...(row.reference && !picked && !change && !["declined", "cancelled", "expired"].includes(phase)
      ? [{ label: t("bookings.look.code"), value: referenceLabel(row.reference), spoken: t("bookings.detail.copyReference", { code: row.reference }), onPress: () => copy(row.reference!) }]
      : []),
    ...(row.notes ? [{ label: t("bookings.reserve.note"), value: row.notes }] : []),
  ];

  return (
    <>
      <TicketPage title={t("bookings.label.reservation")} progress={ticketProgress("reservation", status.key)} line={row.placeName} onLine={row.placeId && opensPlace(row.placeId) ? () => onPlace(row.placeId!) : null} onBack={onBack} links={links} buttons={buttons}>
        <TicketCard status={status} big={time} lines={note ? [t(note.key, note.values ?? {})] : []} facts={facts} />
        {awaitingPlace(row, now) && !picked ? <TurnOnPush /> : null}
        {picked ? (
          <OfferedTimes row={row} offers={offers} picked={picked} now={now} busy={busy !== null} onPick={setChoice} />
        ) : null}
        {change ? <AskedChange row={row} /> : null}
        {picked || change ? null : (
          <Happened title={t("tickets.look.happened")} events={reservationEvents(row, now).map((e) => ({ what: t(e.key, e.values ?? {}), when: e.when ?? (e.waiting ? t(e.waiting) : null), state: e.state }))} />
        )}
      </TicketPage>
      <Sheet open={calendar} onClose={() => setCalendar(false)} flush>
        <TaskHeader inSheet title={t("bookings.calendar.keepTitle")} back={() => setCalendar(false)} />
        <ScrollView contentContainerStyle={styles.sheet}>
          <KeepInCalendar
            onCalendars={() => {
              setCalendar(false);
              onCalendars();
            }}
          />
        </ScrollView>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: { padding: space.lg },
});

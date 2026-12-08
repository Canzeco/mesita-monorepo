import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Skeleton } from "@/components/skeleton";
import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { answerReservationChange, cancelReservation, confirmReservation, type Reservation } from "../api";
import { canCancelNow, canRescheduleNow, changeWaits, reservationNote } from "../notes";
import { reservationKeys, useReservation } from "../queries";
import { isLive, isOver, RESERVATION_FLOW, reservationStatus, stepLabel, type ReservationStatusKey } from "../status";
import { whenLine } from "../when";
import { useNow } from "./halves";
import { KeepInCalendar } from "./keep-in-calendar";

/** THE TICKET HEADER (MESITA-4097/4115, the web's activity/TicketParts
 *  TicketHeader): the place's round photo, its name, the "when" line, the
 *  time large (where a visit puts its amount), and the one status box. */
function TicketHeader({ photo, place, when, time, status }: { photo: string | null; place: string; when: string; time: string; status: TicketStatus }) {
  return (
    <View>
      <View style={styles.headerRow}>
        {photo ? <Image source={photo} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
        <View style={styles.headerWords}>
          <Text role="heading" numberOfLines={1}>{place}</Text>
          <Text role="small" tone="muted" numberOfLines={1}>{when}</Text>
        </View>
      </View>
      <Text role="cover" style={styles.amount}>{time}</Text>
      <View style={styles.statusWrap}>
        <StatusBox status={status} />
      </View>
    </View>
  );
}

/** The happy path as a stepper, in the catalog's words (MESITA-5580):
 *  Pending → Calling → Confirmed → Completed. A reservation off that path
 *  (cancelled, declined, expired) draws nothing — the banner
 *  below says why instead (the web's ReservationDetailBody LifecycleStepper:
 *  a half-lit ladder for a dead one reads as "still going"). */
function LifecycleStepper({ phase }: { phase: ReservationStatusKey }) {
  const t = useT();
  const index = RESERVATION_FLOW.indexOf(phase);
  if (index < 0) return null;
  return (
    <View style={styles.flow} accessible accessibilityRole="progressbar" accessibilityLabel={`${t("bookings.detail.progress")}: ${stepLabel(phase)}`}>
      {RESERVATION_FLOW.map((step, i) => {
        const done = i <= index;
        return (
          <View key={step} style={styles.flowStep}>
            <View style={[styles.flowBar, done && styles.flowBarOn]} />
            <Text role="label" tone={i === index ? "ink" : done ? "muted" : "border"} numberOfLines={1}>
              {stepLabel(step)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Pick an offered time (MESITA-5385, the web's showOffers): a place that
 *  couldn't take the asked slot while booking offers others; picking one
 *  confirms it on the spot, no a2 call needed. */
function OfferedTimes({
  alternatives,
  busy,
  onPick,
}: {
  alternatives: Reservation["alternatives"];
  busy: boolean;
  onPick: (alt: Reservation["alternatives"][number]) => void;
}) {
  const t = useT();
  const offers = alternatives.filter((alt) => alt.time);
  if (offers.length === 0) return null;
  return (
    <View style={styles.panel}>
      <Text role="label">{t("bookings.detail.pickOffered")}</Text>
      {offers.map((alt) => {
        const label = [alt.date, alt.time, alt.note].filter(Boolean).join(" · ");
        return (
          <Button
            key={`${alt.date ?? ""}-${alt.time}-${alt.note ?? ""}`}
            label={label}
            kind="secondary"
            disabled={busy}
            onPress={() => onPick(alt)}
          />
        );
      })}
    </View>
  );
}

/** Accept or decline a change the place asked for (MESITA-4073, the web's
 *  ReservationDetailBody "change" section): the table stays as it is
 *  until the guest answers. */
function PendingChange({
  row,
  busy,
  onAnswer,
}: {
  row: Reservation;
  busy: boolean;
  onAnswer: (accept: boolean) => void;
}) {
  const t = useT();
  return (
    <View style={styles.panel}>
      <Text role="label">{t("bookings.detail.placeAsksChange")}</Text>
      <View style={styles.changeLines}>
        {row.changeReservedAt ? (
          <Text role="small">
            <Text role="small" tone="muted">{`${t("bookings.detail.changeTime")} `}</Text>
            {whenLine(row.when, row.timezone)}
            {" → "}
            <Text role="label">{whenLine(row.changeReservedAt, row.timezone)}</Text>
          </Text>
        ) : null}
        {row.changePartySize ? (
          <Text role="small">
            <Text role="small" tone="muted">{`${t("bookings.detail.changeTableFor")} `}</Text>
            {row.party}
            {" → "}
            <Text role="label">{row.changePartySize}</Text>
          </Text>
        ) : null}
        {row.changeNote ? <Text role="small" tone="muted">{`"${row.changeNote}"`}</Text> : null}
      </View>
      <View style={styles.changeButtons}>
        <View style={styles.changeButton}>
          <Button label="Accept" disabled={busy} onPress={() => onAnswer(true)} />
        </View>
        <View style={styles.changeButton}>
          <Button label="Decline" kind="secondary" disabled={busy} onPress={() => onAnswer(false)} />
        </View>
      </View>
    </View>
  );
}

/** The reference, tap to copy (the web's ReservationDetailBody): the 8-digit
 *  code the agents speak on calls. */
function ReferenceRow({ code }: { code: string }) {
  const t = useT();
  const copyCode = async () => {
    const done = await Clipboard.setStringAsync(code).catch(() => false);
    toast(done ? t("bookings.detail.referenceCopied") : t("bookings.detail.copyFailed", { code }));
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("bookings.detail.copyReference", { code })}
      onPress={() => void copyCode()}
      style={({ pressed }) => [styles.referenceRow, pressed && pressedStyle]}
    >
      <Text role="small" tone="muted">{t("bookings.detail.reference")}</Text>
      <View style={styles.referenceCode}>
        <Text role="label">{code}</Text>
        <Icon name="copy" size={14} color={colors.muted} />
      </View>
    </Pressable>
  );
}

export function ReservationScreen({
  id,
  onReschedule,
  onList,
  onPlace,
  onBookAgain,
  onCalendars,
}: {
  id: string;
  onReschedule: () => void;
  onList: () => void;
  /** View place: the place's own screen. */
  onPlace: (placeId: string) => void;
  /** Book again: the place's Reserve screen. */
  onBookAgain: (placeId: string) => void;
  /** Keep in your calendar's "Calendars": Bookings › Calendar. */
  onCalendars: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const now = useNow();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  // A catalog key (MESITA-5833), read on screen.
  const [actionError, setActionError] = useState<string | null>(null);
  // Its own read by id (the web's useReservationById); live.ts reads it again
  // on a reservation event, and it polls every 10 s while the place has not
  // answered and no live channel is open.
  const query = useReservation(id);
  const copy = useErrorCopy(query.error);
  const reread = () => queryClient.invalidateQueries({ queryKey: reservationKeys.all });
  if (query.isPending) return <Skeleton style={styles.fill} />;
  // A failed first read: nothing is known about it, so never "not found".
  if (query.isError && !query.data) {
    return <ErrorState title={t("bookings.detail.loadFailed")} message={t("bookings.list.checkConnection")} offline={copy.offline} onRetry={() => void query.refetch()} />;
  }
  const row = query.data;
  if (!row) {
    return (
      <View style={styles.fill}>
        <EmptyState icon="calendar-x" title={t("bookings.detail.notFoundTitle")} message={t("bookings.detail.notFoundLine")} />
      </View>
    );
  }
  const stateNote = reservationNote(row, now);
  const when = whenLine(row.when, row.timezone);
  const status = reservationStatus(row, now);
  const phase = status.key;
  // "Fri Nov 13 · 9:00 PM": the time is the large line, the day (plus the
  // table's size) sits under the place (the web's ReservationDetailBody).
  const parts = when.split(" · ");
  const time = parts.length > 1 ? parts.pop()! : null;
  const dayLine = [parts.join(" · "), row.party ? t("bookings.detail.tableFor", { count: row.party }) : null].filter(Boolean).join(" · ");
  const cancel = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await cancelReservation(row.id);
      setAsk(false);
      toast(t("bookings.actions.cancelled"));
      await reread();
    } catch {
      // The web's words; the question stays open so Yes can be tried again.
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  // The place offered other times while booking (MESITA-5385, the web's
  // showOffers): one tap confirms it, no a2 call needed.
  const showOffers = (phase === "pending" || phase === "calling") && row.alternatives.some((alt) => alt.time);
  // A change the place asked for on a confirmed table (MESITA-4073, the
  // web's pendingChangeOf): the table stays as it is until answered.
  const showChange = changeWaits(row, now);
  // The in-app "confirm in app" ack (MESITA-787, the web's showAck): a
  // confirmed table the guest asked to hear about in-app, not by call.
  const showAck = row.state === "confirmed" && !row.guestConfirmedAt && row.guestNotify === "app";
  const over = isOver(phase);
  const pickOffer = async (alt: Reservation["alternatives"][number]) => {
    setActionBusy(true);
    setActionError(null);
    try {
      await confirmReservation(row.id, { ...(alt.date ? { newDate: alt.date } : {}), newTime: alt.time });
      await reread();
    } catch {
      setActionError("bookings.detail.confirmFailedDot");
    } finally {
      setActionBusy(false);
    }
  };
  const answerChange = async (accept: boolean) => {
    setActionBusy(true);
    setActionError(null);
    try {
      await answerReservationChange(row.id, accept);
      toast(t(accept ? "bookings.detail.changeAccepted" : "bookings.detail.changeKept"));
      await reread();
    } catch {
      setActionError(accept ? "bookings.detail.acceptFailed" : "bookings.detail.declineFailed");
    } finally {
      setActionBusy(false);
    }
  };
  const confirmAck = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await confirmReservation(row.id);
      await reread();
    } catch {
      setActionError("bookings.detail.confirmFailedDot");
    } finally {
      setActionBusy(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.page} testID="reservation">
      {/* ONE TICKET BOX (MESITA-5215): the header, the lifecycle while the
          table is still on its way, the note the status does not say, and
          the reference at its foot. */}
      <View style={styles.ticket}>
        <TicketHeader
          photo={row.placePhoto}
          place={row.placeName || "Reservation"}
          when={dayLine}
          time={time ?? when}
          status={status}
        />
        {RESERVATION_FLOW.includes(phase) ? <LifecycleStepper phase={phase} /> : null}
        {stateNote ? <Text role="small" tone="muted">{t(stateNote.key, stateNote.values ?? {})}</Text> : null}
        {row.reference ? <ReferenceRow code={row.reference} /> : null}
      </View>
      {row.notes ? <Text role="body">{row.notes}</Text> : null}
      {showOffers ? <OfferedTimes alternatives={row.alternatives} busy={actionBusy} onPick={(alt) => void pickOffer(alt)} /> : null}
      {showChange ? <PendingChange row={row} busy={actionBusy} onAnswer={(accept) => void answerChange(accept)} /> : null}
      {actionError ? <Text role="small" tone="danger" accessibilityRole="alert">{t(actionError)}</Text> : null}
      {showAck ? (
        <Button label={actionBusy ? "Confirming…" : "Got it — confirm in app"} busy={actionBusy} disabled={actionBusy} onPress={() => void confirmAck()} />
      ) : null}
      {/* Confirmed and still ahead only (MESITA-5308). */}
      {row.state === "confirmed" && isLive(row, now) ? <KeepInCalendar onCalendars={onCalendars} /> : null}
      {/* THE ACTIONS, ONE PANEL OF ROWS (MESITA-4115/5215, the web's
          reservation-actions.tsx): View place, Book again once it is over,
          Reschedule and Cancel while the table is still the guest's. */}
      {!ask ? (
        <SettingsGroup>
          {row.placeId ? (
            <SettingsRow icon="map-pin" label="View place" sub={t("bookings.actions.viewPlaceHint")} onPress={() => onPlace(row.placeId!)} />
          ) : null}
          {over && row.placeId ? (
            <SettingsRow icon="calendar" label="Book again" sub={t("bookings.actions.bookAgainHint")} onPress={() => onBookAgain(row.placeId!)} />
          ) : null}
          {canRescheduleNow(row, now) ? (
            <SettingsRow icon="calendar-clock" label="Reschedule" sub={t("bookings.actions.rescheduleHint")} onPress={onReschedule} />
          ) : null}
          {canCancelNow(row, now) ? (
            <SettingsRow icon="x-circle" label="Cancel reservation" sub={t("bookings.actions.cancelHint")} onPress={() => {
              setFailed(false);
              setAsk(true);
            }} />
          ) : null}
        </SettingsGroup>
      ) : (
        <View style={styles.ask}>
          <Text role="heading">{t("bookings.actions.cancelTitle")}</Text>
          <Text role="body" tone="muted">{t("bookings.actions.cancelBody", { place: row.placeName || t("bookings.detail.yourReservation"), when })}</Text>
          {failed ? <Text role="small">{t("bookings.actions.cancelFailed")}</Text> : null}
          <Button label={busy ? "Cancelling…" : "Yes, cancel it"} busy={busy} disabled={busy} onPress={() => void cancel()} />
          <Button label="Keep it" kind="secondary" disabled={busy} onPress={() => {
            setAsk(false);
            setFailed(false);
          }} />
        </View>
      )}
      <Button label="Your reservations" kind="quiet" onPress={onList} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: space.lg, gap: space.sm },
  ask: { gap: space.sm },
  ticket: { backgroundColor: colors.paper, borderRadius: radius.panel, padding: space.md, gap: space.md },
  headerRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  photo: { width: 48, height: 48, borderRadius: radius.full, backgroundColor: colors.fill },
  headerWords: { flex: 1, minWidth: 0, gap: 2 },
  amount: { marginTop: space.xs },
  statusWrap: { marginTop: space.xs, alignItems: "flex-start" },
  flow: { flexDirection: "row", gap: space.sm },
  flowStep: { flex: 1, minWidth: 0, gap: space.xs },
  flowBar: { height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  flowBarOn: { backgroundColor: colors.ink },
  referenceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: space.sm,
    marginTop: space.xs,
  },
  referenceCode: { flexDirection: "row", alignItems: "center", gap: space.xs },
  panel: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius["2xl"],
    padding: space.md,
    gap: space.sm,
  },
  changeLines: { gap: space.xs },
  changeButtons: { flexDirection: "row", gap: space.sm },
  changeButton: { flex: 1 },
});

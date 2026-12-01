import { Image } from "expo-image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { cancelReservation, listReservations } from "../api";
import { isLive, PHASE_LABEL, RESERVATION_FLOW, reservationPhase, reservationStatus, type ReservationPhase } from "../status";
import { whenLine } from "../when";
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

/** The happy path as a stepper: created → booking → confirmed → passed. A
 *  reservation off that path (cancelled/failed) draws nothing — the banner
 *  below says why instead (the web's ReservationDetailBody LifecycleStepper:
 *  a half-lit ladder for a dead one reads as "still going"). */
function LifecycleStepper({ phase }: { phase: ReservationPhase }) {
  const index = RESERVATION_FLOW.indexOf(phase);
  if (index < 0) return null;
  return (
    <View style={styles.flow} accessibilityLabel="Reservation progress">
      {RESERVATION_FLOW.map((step, i) => {
        const done = i <= index;
        return (
          <View key={step} style={styles.flowStep}>
            <View style={[styles.flowBar, done && styles.flowBarOn]} />
            <Text role="label" tone={i === index ? "ink" : done ? "muted" : "border"} numberOfLines={1}>
              {PHASE_LABEL[step]}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function ReservationScreen({
  id,
  onReschedule,
  onList,
}: {
  id: string;
  onReschedule: () => void;
  onList: () => void;
}) {
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const query = useQuery({ queryKey: ["reservations"], queryFn: ({ signal }) => listReservations(signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  const row = query.data.find((item) => item.id === id);
  if (!row) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text role="body">That reservation is not on this account.</Text>
      </ScrollView>
    );
  }
  const when = whenLine(row.when, row.timezone);
  const phase = reservationPhase(row);
  // "Fri Nov 13 · 9:00 PM": the time is the large line, the day (plus the
  // table's size) sits under the place (the web's ReservationDetailBody).
  const parts = when.split(" · ");
  const time = parts.length > 1 ? parts.pop()! : null;
  const dayLine = [parts.join(" · "), row.party ? `Table for ${row.party}` : null].filter(Boolean).join(" · ");
  const cancel = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await cancelReservation(row.id);
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
      setAsk(false);
    } catch {
      // The web's words; the question stays open so Yes can be tried again.
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.page} testID="reservation">
      {/* ONE TICKET BOX (MESITA-5215): the header, the lifecycle while the
          table is still on its way, and the reference at its foot. */}
      <View style={styles.ticket}>
        <TicketHeader
          photo={row.placePhoto}
          place={row.placeName || "Reservation"}
          when={dayLine}
          time={time ?? when}
          status={reservationStatus(row, now)}
        />
        {RESERVATION_FLOW.includes(phase) ? <LifecycleStepper phase={phase} /> : null}
        {row.reference ? (
          <View style={styles.referenceRow}>
            <Text role="small" tone="muted">Reference</Text>
            <Text role="label">{row.reference}</Text>
          </View>
        ) : null}
      </View>
      {row.notes ? <Text role="body">{row.notes}</Text> : null}
      {/* Confirmed and still ahead only (MESITA-5308). */}
      {row.state === "confirmed" && isLive(row, now) ? <KeepInCalendar /> : null}
      {isLive(row, now) ? <Button label="Reschedule" kind="secondary" onPress={onReschedule} /> : null}
      {isLive(row, now) && !ask ? (
        <Button label="Cancel reservation" kind="danger" onPress={() => setAsk(true)} />
      ) : null}
      {ask ? (
        <View style={styles.ask}>
          <Text role="heading">Cancel this reservation?</Text>
          <Text role="body" tone="muted">{`${row.placeName || "Reservation"} · ${when}. We'll stop calling and let the place know. You can always book again.`}</Text>
          {failed ? <Text role="small">{"Couldn't cancel the reservation."}</Text> : null}
          <Button label={busy ? "Cancelling…" : "Yes, cancel it"} busy={busy} disabled={busy} onPress={() => void cancel()} />
          <Button label="Keep it" kind="secondary" disabled={busy} onPress={() => {
            setAsk(false);
            setFailed(false);
          }} />
        </View>
      ) : null}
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
});

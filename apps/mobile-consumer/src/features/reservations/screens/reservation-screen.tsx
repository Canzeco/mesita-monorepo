import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { space } from "@/theme";

import { cancelReservation, listReservations } from "../api";
import { isLive, reservationStatus } from "../status";
import { whenLine } from "../when";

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
  const at = row.when ? new Date(row.when) : null;
  const add = () => {
    if (!at || Number.isNaN(at.getTime())) return;
    const stamp = at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const end = new Date(at.getTime() + 90 * 60 * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const title = encodeURIComponent(row.placeName || "Reservation");
    void Linking.openURL(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${stamp}/${end}`);
  };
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
      <Text role="title">{row.placeName || "Reservation"}</Text>
      {/* The row's one status, in its box (MESITA-5282). */}
      <StatusBox status={reservationStatus(row, now)} />
      {when ? <Text role="body">{when}</Text> : null}
      {row.party ? <Text role="body">{`Table for ${row.party}`}</Text> : null}
      {row.reference ? <Text role="small" tone="muted">{row.reference}</Text> : null}
      {row.notes ? <Text role="body">{row.notes}</Text> : null}
      <Button label="Add to calendar" kind="secondary" onPress={add} />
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
});

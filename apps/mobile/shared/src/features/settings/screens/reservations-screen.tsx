import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { MonthBar, RESERVATIONS_PAGE, useGuestPlan, useNow, useReservationHalf, type Reservation } from "@/features/reservations";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { TicketList } from "../components/ticket-list";
import { inOrder, reservationTicketRows } from "../ticket-rows";

/** ME › RESERVATIONS (Pato, 2026-12-14, MESITA-6959): the guest's tables on
 *  their own page, out of Tickets, in Tickets' rows: the next table first
 *  under Upcoming, every table that ended, however it ended, under Past
 *  (MESITA-7158). On top, how many of this month's reservations are used. A
 *  row opens its reservation. */
export function ReservationsScreen({ onReservation, onFind }: { onReservation: (id: string) => void; onFind: () => void }) {
  const t = useT();
  // Two reads, RESERVATIONS_PAGE rows each; live.ts reads them again on a
  // reservation event. A row in both is one row.
  const ahead = useReservationHalf("upcoming");
  const past = useReservationHalf("past");
  // A month that did not load draws no bar and hides no reservation.
  const month = useGuestPlan().data ?? null;
  const now = useNow();
  const parts = [ahead, past];
  const tables = [...new Map([...(past.data ?? []), ...(ahead.data ?? [])].map((r) => [r.id, r])).values()];
  const rows = inOrder(reservationTicketRows(tables, now));
  const pending = parts.some((q) => q.isPending);
  const failed = parts.filter((q) => q.isError);
  const copy = useErrorCopy(failed[0]?.error ?? null);
  const retry = () => failed.forEach((q) => void q.refetch());
  // THE CAP, SAID: a read that came back full may leave older ones unread.
  const capped = (past.data?.length ?? 0) >= RESERVATIONS_PAGE;
  if (pending) return <View style={styles.fill}><Skeleton style={styles.bone} /></View>;
  if (failed.length === parts.length) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={retry} />;
  if (rows.length === 0 && failed.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={styles.top}><MonthBar view={month} says="used" /></View>
        <EmptyState
          icon="calendar-clock"
          title={t("tickets.empty.reservations")}
          message={t("bookings.list.emptyUpcomingLine")}
          action={{ label: t("bookings.list.findPlace"), onPress: onFind }}
        />
      </View>
    );
  }
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.body}>
      <MonthBar view={month} says="used" />
      {failed.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={retry} style={styles.missing}>
          <Text role="small" tone="muted">{t("tickets.someFailed")}</Text>
          <Text role="label">{t("pay.checkoutRetry")}</Text>
        </Pressable>
      ) : null}
      {rows.length > 0 ? <TicketList rows={rows} groups={{ open: t("bookings.list.upcoming"), over: t("bookings.list.past") }} onOpen={(row) => onReservation((row.from as Reservation).id)} /> : null}
      {capped ? <Text role="small" tone="muted" style={styles.note}>{t("bookings.list.latestOnly", { n: RESERVATIONS_PAGE })}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  bone: { flex: 1, margin: space.sm, borderRadius: radius.panel },
  empty: { flex: 1, backgroundColor: colors.paper },
  top: { padding: space.sm },
  body: { padding: space.sm, gap: space.sm },
  note: { textAlign: "center" },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md },
});

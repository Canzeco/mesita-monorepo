import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import type { IconName } from "@/components/icon";
import { PageTabs } from "@/components/page-tabs";
import { Text } from "@/components/text";
import { left, RESERVATIONS_PAGE, resetDay, useGuestPlan, useNow, useReservationHalf, type Reservation } from "@/features/reservations";
import { useMarkAreaSeen } from "@/features/notifications";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { Calendars } from "../components/calendars";
import { TicketList, TicketListWait } from "../components/ticket-list";
import { inOrder, reservationTicketRows, type TicketRow } from "../ticket-rows";

// UPCOMING · PAST · CALENDAR · LIMITS (Pato, 2026-12-17: Upcoming at the left,
// MESITA-7256), in Tickets' bar; Upcoming opens first.
const TABS = [
  { id: "upcoming", label: "bookings.list.upcoming", icon: "calendar-clock" },
  { id: "past", label: "bookings.list.past", icon: "history" },
  { id: "calendar", label: "bookings.list.calendar", icon: "calendar-days" },
  { id: "limits", label: "bookings.list.limits", icon: "gauge" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type ReservationsTab = (typeof TABS)[number]["id"];

/** The tab a link names, else Upcoming. */
export function reservationsTab(value: unknown): ReservationsTab {
  return TABS.find((row) => row.id === value)?.id ?? "upcoming";
}

/** ME › RESERVATIONS (Pato, 2026-12-14, MESITA-6959): the guest's tables on
 *  their own page, out of Tickets, in Tickets' rows. Upcoming, the next table
 *  first; Past, every table that ended, however it ended (MESITA-7158);
 *  Calendar, connecting Google, Apple or Outlook, which then keeps every
 *  confirmed table (MESITA-7256: never a month to read); Limits, how many of
 *  this month's reservations are left. A row opens its reservation. */
export function ReservationsScreen({ initialTab = "upcoming", onReservation, onFind }: {
  initialTab?: ReservationsTab;
  onReservation: (id: string) => void;
  onFind: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<ReservationsTab>(initialTab);
  useMarkAreaSeen("reservations");
  return (
    <View style={styles.fill}>
      <PageTabs tabs={TABS.map((row) => ({ ...row, label: t(row.label) }))} on={tab} onPick={setTab} />
      {tab === "limits" ? <Limits /> : tab === "calendar" ? <Connect /> : <Tables key={tab} tab={tab} onReservation={onReservation} onFind={onFind} />}
    </View>
  );
}

function Tables({ tab, onReservation, onFind }: { tab: "past" | "upcoming"; onReservation: (id: string) => void; onFind: () => void }) {
  const t = useT();
  // Two reads, RESERVATIONS_PAGE rows each; live.ts reads them again on a
  // reservation event. A row in both is one row. Every tab needs both: a
  // table whose time just passed is still in the upcoming read.
  const ahead = useReservationHalf("upcoming");
  const past = useReservationHalf("past");
  const now = useNow();
  const parts = [ahead, past];
  const tables = [...new Map([...(past.data ?? []), ...(ahead.data ?? [])].map((r) => [r.id, r])).values()];
  const all = inOrder(reservationTicketRows(tables, now));
  const rows = all.filter((row) => row.open === (tab === "upcoming"));
  const failed = parts.filter((q) => q.isError);
  const copy = useErrorCopy(failed[0]?.error ?? null);
  const retry = () => failed.forEach((q) => void q.refetch());
  const open = (row: TicketRow) => onReservation((row.from as Reservation).id);
  // THE CAP, SAID: a read that came back full may leave older ones unread.
  const capped = tab !== "upcoming" && (past.data?.length ?? 0) >= RESERVATIONS_PAGE;
  if (parts.some((q) => q.isPending)) return <TicketListWait />;
  if (failed.length === parts.length) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={retry} />;
  if (rows.length === 0 && failed.length === 0) {
    return tab === "past"
      ? <EmptyState icon="history" title={t("bookings.list.noPast")} message={t("bookings.list.noPastLine")} />
      : <EmptyState icon="calendar-clock" title={t("bookings.list.noUpcoming")} message={t("bookings.list.emptyUpcomingLine")} action={{ label: t("bookings.list.findPlace"), onPress: onFind }} />;
  }
  return (
    <ScrollView contentContainerStyle={styles.body}>
      {failed.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={retry} style={styles.missing}>
          <Text role="small" tone="muted">{t("tickets.someFailed")}</Text>
          <Text role="label">{t("pay.checkoutRetry")}</Text>
        </Pressable>
      ) : null}
      {rows.length > 0 ? <TicketList rows={rows} onOpen={open} /> : null}
      {capped ? <Text role="small" tone="muted" style={styles.note}>{t("bookings.list.latestOnly", { n: RESERVATIONS_PAGE })}</Text> : null}
    </ScrollView>
  );
}

/** CALENDAR: the guest's own calendars, the rows Integrations has. */
function Connect() {
  const t = useT();
  return (
    <ScrollView contentContainerStyle={styles.connect}>
      <Calendars onPaper />
      <Text role="small" tone="muted" style={styles.note}>{t("bookings.calendar.keepExplain")}</Text>
    </ScrollView>
  );
}

/** LIMITS (Pato, MESITA-7258: "better simple design"): one big number and what
 *  counts (docs/reservations/reservation-cap.md). The number is the server's. */
function Limits() {
  const t = useT();
  const locale = useLocale();
  const plan = useGuestPlan();
  const copy = useErrorCopy(plan.error);
  if (plan.isPending) return <TicketListWait />;
  if (!plan.data) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void plan.refetch()} />;
  // Off, or an old server that does not say: no number to show.
  if (plan.data.cap_lifted !== false) return <EmptyState icon="gauge" title={t("bookings.limits.none")} message={t("bookings.limits.noneLine")} />;
  return (
    <View style={styles.limit}>
      <Text role="payHuge">{left(plan.data)}</Text>
      <Text role="heading" style={styles.limitWords}>{t("bookings.limits.left", { count: left(plan.data) })}</Text>
      <Text role="body" tone="muted" style={styles.limitWords}>{t("bookings.limits.counts", { cap: plan.data.cap, date: resetDay(undefined, locale) })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  body: { paddingTop: space.xs, paddingBottom: space.xl, gap: space.sm },
  connect: { padding: space.lg, gap: space.md },
  note: { textAlign: "center" },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  limit: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.xl },
  limitWords: { textAlign: "center" },
});

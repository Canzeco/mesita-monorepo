import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { PageTabs } from "@/components/page-tabs";
import { Text } from "@/components/text";
import { MonthBar, RESERVATIONS_PAGE, resetDay, useGuestPlan, useNow, useReservationHalf, type Reservation } from "@/features/reservations";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { ReservationMonth } from "../components/reservation-month";
import { TicketList, TicketListWait } from "../components/ticket-list";
import { inOrder, reservationTicketRows, type TicketRow } from "../ticket-rows";

// PAST · UPCOMING · CALENDAR · LIMITS (Pato, 2026-12-17, MESITA-7234), in
// Tickets' bar; Upcoming opens first.
const TABS = [
  { id: "past", label: "bookings.list.past", icon: "history" },
  { id: "upcoming", label: "bookings.list.upcoming", icon: "calendar-clock" },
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
 *  Calendar, both on a month; Limits, how many of this month's reservations
 *  are used. A row opens its reservation. */
export function ReservationsScreen({ initialTab = "upcoming", onReservation, onFind, onCalendars }: {
  initialTab?: ReservationsTab;
  onReservation: (id: string) => void;
  onFind: () => void;
  /** Integrations, where the guest's own calendar is connected. */
  onCalendars: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<ReservationsTab>(initialTab);
  return (
    <View style={styles.fill}>
      <PageTabs tabs={TABS.map((row) => ({ ...row, label: t(row.label) }))} on={tab} onPick={setTab} />
      {tab === "limits" ? <Limits /> : <Tables key={tab} tab={tab} onReservation={onReservation} onFind={onFind} onCalendars={onCalendars} />}
    </View>
  );
}

function Tables({ tab, onReservation, onFind, onCalendars }: { tab: "past" | "upcoming" | "calendar"; onReservation: (id: string) => void; onFind: () => void; onCalendars: () => void }) {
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
  const rows = tab === "calendar" ? all : all.filter((row) => row.open === (tab === "upcoming"));
  const failed = parts.filter((q) => q.isError);
  const copy = useErrorCopy(failed[0]?.error ?? null);
  const retry = () => failed.forEach((q) => void q.refetch());
  const open = (row: TicketRow) => onReservation((row.from as Reservation).id);
  // THE CAP, SAID: a read that came back full may leave older ones unread.
  const capped = tab !== "upcoming" && (past.data?.length ?? 0) >= RESERVATIONS_PAGE;
  if (parts.some((q) => q.isPending)) return <TicketListWait />;
  if (failed.length === parts.length) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={retry} />;
  if (rows.length === 0 && failed.length === 0 && tab !== "calendar") {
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
      {tab === "calendar" ? <ReservationMonth rows={rows} onOpen={open} /> : rows.length > 0 ? <TicketList rows={rows} onOpen={open} /> : null}
      {capped ? <Text role="small" tone="muted" style={styles.note}>{t("bookings.list.latestOnly", { n: RESERVATIONS_PAGE })}</Text> : null}
      {tab === "calendar" ? (
        <Pressable accessibilityRole="button" onPress={onCalendars} style={({ pressed }) => [styles.keep, pressed && pressedStyle]}>
          <Icon name="calendar-check" size={20} strokeWidth={2} />
          <View style={styles.words}>
            <Text role="strong">{t("bookings.calendar.keepTitle")}</Text>
            <Text role="small" tone="muted">{t("bookings.calendar.keepExplain")}</Text>
          </View>
          <Icon name="chevron-right" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/** LIMITS: the month's bar, then what counts (docs/reservations/
 *  reservation-cap.md). Its number is the server's. */
function Limits() {
  const t = useT();
  const locale = useLocale();
  const plan = useGuestPlan();
  const copy = useErrorCopy(plan.error);
  if (plan.isPending) return <TicketListWait />;
  if (!plan.data) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void plan.refetch()} />;
  // Off, or an old server that does not say: no number to show.
  if (plan.data.cap_lifted !== false) return <EmptyState icon="gauge" title={t("bookings.limits.none")} message={t("bookings.limits.noneLine")} />;
  const rules: [IconName, string][] = [
    ["phone", t("bookings.limits.counts")],
    ["calendar-clock", t("bookings.limits.moves")],
    ["rotate-ccw", t("bookings.limits.resets", { date: resetDay(undefined, locale) })],
    ["clock", t("bookings.limits.daily")],
  ];
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <MonthBar view={plan.data} says="used" />
      <View style={styles.rules}>
        {rules.map(([icon, line], i) => (
          <View key={icon} style={[styles.rule, i > 0 && styles.line]}>
            <Icon name={icon} size={20} strokeWidth={2} />
            <Text role="body" style={styles.words}>{line}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  body: { paddingTop: space.xs, paddingBottom: space.xl, gap: space.sm },
  note: { textAlign: "center" },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  words: { flex: 1, gap: 2 },
  keep: { flexDirection: "row", alignItems: "center", gap: space.md, marginHorizontal: space.lg, marginTop: space.md, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.fill },
  rules: { paddingHorizontal: space.lg },
  rule: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
});

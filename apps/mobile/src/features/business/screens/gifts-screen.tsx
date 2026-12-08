import { StyleSheet, View } from "react-native";

import { CreditBadge, GuestAvatar, StatusBox } from "@/components/badges";
import { DataTable, type Column } from "@/components/data-table";
import { DetailSheet } from "@/components/detail-sheet";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { space } from "@/theme";

import { giftsAnalytics } from "../monitor/api";
import { cents, count, money, moneyLines, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

/** MONITOR › GIFTS (web gifts/page.tsx): credit one guest sent another,
 *  who took it, what it was worth. */
export function GiftsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "gifts", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const a = !m.filtered && first ? giftsAnalytics.safeParse(first.analytics) : null;
  const to = (r: MonitorRow) => r.other ?? (r.payload.status === "open" ? "Not taken yet" : "—");
  const status = (r: MonitorRow) => ({ label: rowStatus("gifts", r), tone: rowTicket("gifts", r)?.color ?? ("grey" as const) });
  const columns: Column<MonitorRow>[] = [
    {
      key: "from",
      label: "From",
      width: 168,
      cell: (r) => (
        <View style={styles.guest}>
          <GuestAvatar photo={r.customer ? (r.face?.avatar_url ?? null) : null} instagram={r.customer ? (r.face?.instagram ?? false) : false} size={28} />
          <Text role="small" numberOfLines={1} tone={r.customer ? "ink" : "muted"} style={styles.shrink}>
            {r.guest ?? "Deleted guest"}
          </Text>
        </View>
      ),
    },
    { key: "to", label: "To", width: 140, cell: to },
    { key: "when", label: "When", width: 132, cell: (r) => when(r.at, timezone, lng) },
    { key: "amount", label: "Amount", width: 104, numeric: true, cell: (r) => money(cents(r, "amount_cents"), r.currency) },
    { key: "status", label: "Status", width: 120, cell: (r) => <StatusBox status={status(r)} /> },
    { key: "id", label: "ID", width: 88, mono: true, cell: (r) => shortId(r.id) },
  ];
  return (
    <MonitorPage tab="gifts" {...m.pageProps}>
      {first ? (
        <>
          {a?.success ? (
            <StatGrid
              stats={[
                { label: "Gifts sent", value: count(a.data.gifts) },
                { label: "Claimed", value: count(a.data.claimed) },
                { label: "Waiting", value: count(a.data.waiting) },
                { label: "Taken back", value: count(a.data.taken_back) },
                { label: "Guests who gave", value: count(a.data.senders) },
                { label: "Friends reached", value: count(a.data.friends) },
                { label: "Last 30 days", value: count(a.data.gifts30d) },
                { label: "Claimed value", value: moneyLines(a.data.claimed_value), wide: true },
                { label: "Waiting value", value: moneyLines(a.data.waiting_value), wide: true },
              ]}
            />
          ) : null}
          <MonitorCard>
            {m.banner}
            {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} fresh={m.fresh} onRowPress={m.openRow} />}
            {m.older}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={`${open.guest ?? "Deleted guest"} → ${open.other ?? (open.payload.status === "open" ? t("monitor.notTakenYet") : "—")}`}
          badge={<CreditBadge kind="gift" />}
          sub={when(open.at, timezone, lng)}
          figure={money(cents(open, "amount_cents"), open.currency)}
          lines={[
            { label: "Amount", value: money(cents(open, "amount_cents"), open.currency) },
            { label: "Status", value: rowStatus("gifts", open) },
          ]}
          actions={m.actions(open)}
          id={shortId(open.id)}
        />
      ) : null}
    </MonitorPage>
  );
}

const styles = StyleSheet.create({
  guest: { flexDirection: "row", alignItems: "center", gap: space.sm },
  shrink: { flexShrink: 1 },
});

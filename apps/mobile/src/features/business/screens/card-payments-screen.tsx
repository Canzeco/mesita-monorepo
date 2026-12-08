import { StyleSheet, View } from "react-native";

import { GuestAvatar, MethodBadges } from "@/components/badges";
import { DataTable, type Column } from "@/components/data-table";
import { DetailSheet } from "@/components/detail-sheet";
import { Text } from "@/components/text";
import { space } from "@/theme";

import { cents, linkLabel, money, paymentCents, rowStatus, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

const statusOf = (r: MonitorRow) => (r.payload.status === "paid" ? "Paid" : rowStatus("payments", r));
const visitsOf = (r: MonitorRow) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—";

/** MONITOR › CARD PAYMENTS (web money/page.tsx): the Stripe card charges,
 *  reached by links, not in the menu; no analytics. */
export function CardPaymentsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "payments", { id, customer });
  const { lng, first, rows, open, timezone } = m;
  const columns: Column<MonitorRow>[] = [
    {
      key: "guest",
      label: "Guest",
      width: 168,
      cell: (r) => (
        <View style={styles.guest}>
          <GuestAvatar photo={r.customer ? (r.face?.avatar_url ?? null) : null} instagram={r.customer ? (r.face?.instagram ?? false) : false} size={28} />
          <Text role="small" numberOfLines={1} tone={r.customer ? "ink" : "muted"} style={styles.name}>
            {r.guest ?? "Deleted guest"}
          </Text>
        </View>
      ),
    },
    { key: "when", label: "When", width: 132, cell: (r) => when(r.at, timezone, lng) },
    { key: "amount", label: "Amount", width: 104, numeric: true, cell: (r) => money(paymentCents(r), r.currency) },
    { key: "status", label: "Status", width: 120, cell: statusOf },
    { key: "visit", label: "Visit", width: 128, cell: visitsOf },
    { key: "id", label: "ID", width: 88, mono: true, cell: (r) => shortId(r.id) },
  ];
  return (
    <MonitorPage tab="card-payments" {...m.pageProps}>
      {first ? (
        <MonitorCard>
          {m.banner}
          {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} fresh={m.fresh} onRowPress={m.openRow} />}
          {m.older}
        </MonitorCard>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<MethodBadges card={cents(open, "card_cents") > 0} cash={cents(open, "outside_cents") > 0} credit={cents(open, "credit_cents") > 0} />}
          sub={when(open.at, timezone, lng)}
          figure={money(paymentCents(open), open.currency)}
          lines={[
            { label: "Amount", value: money(paymentCents(open), open.currency) },
            { label: "Status", value: statusOf(open) },
            { label: "Visit", value: visitsOf(open) },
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
  name: { flexShrink: 1 },
});

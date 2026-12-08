import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar, StatusBox, VoucherBadge } from "@/components/badges";
import { DataTable, type Column } from "@/components/data-table";
import { DetailSheet } from "@/components/detail-sheet";
import { Icon } from "@/components/icon";
import { SplitBar } from "@/components/split-bar";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { colors, radius, space } from "@/theme";

import { paymentsState, vouchersAnalytics } from "../monitor/api";
import { cents, count, monitorHref, money, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { noteIn, VOUCHER_INVOICE_LINE, voucherName, voucherTicket } from "../monitor/voucher";

const dash = (c: number, currency: string) => (c > 0 ? money(c, currency) : "—");

/** MONITOR › VOUCHERS (web vouchers/page.tsx): every voucher bought here,
 *  the voucher ticket in its sheet; while vouchers are off, the off frame
 *  (no rows) or one quiet line above them. */
export function VouchersScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "vouchers", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const router = useRouter();
  const { guestId } = useSession();
  const live = useQuery({ queryKey: ["business", "payments-state", guestId, placeId], queryFn: () => paymentsState(placeId) });
  const off = live.data?.vouchersLive === false;
  const toPayments = () => router.push(monitorHref(placeId, "payments") as Href);
  const a = !m.filtered && first ? vouchersAnalytics.safeParse(first.analytics) : null;
  const columns: Column<MonitorRow>[] = [
    {
      key: "guest",
      label: "Guest",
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
    { key: "voucher", label: "Voucher", width: 136, cell: (r) => voucherName(r.payload.voucher) },
    { key: "when", label: "When", width: 132, cell: (r) => when(r.at, timezone, lng) },
    { key: "paid", label: "Paid", width: 96, numeric: true, cell: (r) => money(cents(r, "amount_cents"), r.currency) },
    { key: "bonus", label: "Bonus", width: 96, numeric: true, cell: (r) => dash(cents(r, "bonus_cents"), r.currency) },
    { key: "refunded", label: "Refunded", width: 96, numeric: true, cell: (r) => dash(cents(r, "refunded_cents"), r.currency) },
    { key: "status", label: "Status", width: 132, cell: (r) => <StatusBox status={{ label: rowStatus("vouchers", r), tone: rowTicket("vouchers", r)?.color ?? "grey" }} /> },
    { key: "id", label: "ID", width: 88, mono: true, cell: (r) => shortId(r.id) },
  ];
  const ticket = open ? voucherTicket(open, timezone, t, lng) : null;
  const refund = first ? noteIn(first.refund_note, lng) : null;
  const invoice = first ? (noteIn(first.invoice_note, lng) ?? noteIn(VOUCHER_INVOICE_LINE, lng) ?? VOUCHER_INVOICE_LINE.en) : "";

  return (
    <MonitorPage tab="vouchers" {...m.pageProps}>
      {first ? (
        off && !m.filtered && rows.length === 0 ? (
          <MonitorCard>
            <View style={styles.off}>
              <Text role="label" style={styles.center}>
                {t("monitor.offVouchers")}
              </Text>
              <Pressable accessibilityRole="button" onPress={toPayments} style={({ pressed }) => [styles.turnOn, pressed && styles.pressed]}>
                <Icon name="tag" size={16} color={colors.onBusiness} />
                <Text role="button" style={styles.turnOnText}>
                  Turn on in Payments
                </Text>
              </Pressable>
            </View>
          </MonitorCard>
        ) : (
          <>
            {off ? (
              <Text role="small" tone="muted">
                {t("monitor.offVouchers")}.{" "}
                <Text role="small" style={styles.link} onPress={toPayments} accessibilityRole="link">
                  Turn on in Payments
                </Text>
              </Text>
            ) : null}
            {a?.success ? (
              <StatGrid
                stats={[
                  { label: "Vouchers sold", value: count(a.data.vouchers) },
                  { label: "Guests who bought", value: count(a.data.guests) },
                  { label: "Returning buyers", value: count(a.data.returning) },
                  { label: "Last 7 days", value: count(a.data.vouchers7d) },
                  { label: "Last 30 days", value: count(a.data.vouchers30d) },
                  { label: "Paid", value: money(a.data.paid_cents, first.currency), wide: true },
                  { label: "Bonus given", value: money(a.data.bonus_cents, first.currency), wide: true },
                  { label: "Refunded", value: money(a.data.refunded_cents, first.currency), wide: true },
                ]}
              />
            ) : null}
            <MonitorCard>
              {m.banner}
              {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} fresh={m.fresh} onRowPress={m.openRow} />}
              {m.older}
            </MonitorCard>
          </>
        )
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<VoucherBadge name={voucherName(open.payload.voucher)} />}
          sub={when(open.at, timezone, lng)}
          figure={money(cents(open, "amount_cents"), open.currency)}
          lines={
            ticket
              ? []
              : [
                  { label: "Voucher", value: voucherName(open.payload.voucher) },
                  { label: "Paid", value: money(cents(open, "amount_cents"), open.currency) },
                  { label: "Bonus", value: dash(cents(open, "bonus_cents"), open.currency) },
                  { label: "Refunded", value: dash(cents(open, "refunded_cents"), open.currency) },
                  { label: "Status", value: rowStatus("vouchers", open) },
                ]
          }
          actions={m.actions(open)}
          id={shortId(open.id)}
        >
          {ticket?.paid ? <SplitBar {...ticket.paid} /> : null}
          {ticket?.credits ? <SplitBar {...ticket.credits} /> : null}
          {ticket ? (
            <View style={(ticket.paid || ticket.credits) && styles.ruled}>
              {ticket.fields.map((f) => (
                <View key={f.label} style={styles.field}>
                  <Text role="small" tone="muted">
                    {f.label}
                  </Text>
                  {f.status ? (
                    <StatusBox status={{ label: f.value, tone: f.status }} />
                  ) : (
                    <Text role="small" style={styles.value}>
                      {f.value}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          ) : null}
          {refund ? (
            <Text role="small" tone="muted" style={styles.ruled}>
              {refund}
            </Text>
          ) : null}
          {ticket ? (
            <Text role="small" tone="muted">
              {invoice}
            </Text>
          ) : null}
        </DetailSheet>
      ) : null}
    </MonitorPage>
  );
}

const styles = StyleSheet.create({
  guest: { flexDirection: "row", alignItems: "center", gap: space.sm },
  shrink: { flexShrink: 1 },
  off: { alignItems: "center", gap: space.lg, paddingHorizontal: space.xl, paddingVertical: 64 },
  center: { textAlign: "center" },
  turnOn: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.business },
  turnOnText: { color: colors.onBusiness },
  pressed: { opacity: 0.9 },
  link: { color: colors.ink, textDecorationLine: "underline" },
  ruled: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md },
  field: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md, paddingVertical: 6 },
  value: { flexShrink: 1, textAlign: "right", fontVariant: ["tabular-nums"] },
});

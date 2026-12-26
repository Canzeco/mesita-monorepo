import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { StatusBox, VoucherBadge } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { Icon } from "@/components/icon";
import { SplitBar } from "@/components/split-bar";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { businessColors as colors, radius, space } from "@/theme";

import { bidsKeys } from "../bids/api";
import { paymentsState, vouchersAnalytics } from "../monitor/api";
import { cents, count, monitorHref, money, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { guestLine, PhoneRows, RowFace, type PhoneRow } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";
import { noteIn, VOUCHER_INVOICE_LINE, voucherKind, voucherName, voucherTicket } from "../monitor/voucher";
import { BidsPanel } from "./past-bids-screen";

const dash = (c: number, currency: string) => (c > 0 ? money(c, currency) : "—");

/** MONITOR › VOUCHERS (web vouchers/page.tsx): every voucher bought here,
 *  the voucher ticket in its sheet; while vouchers are off, the off frame
 *  (no rows) or one quiet line above them. */
export function VouchersScreen({ placeId, id, customer, open: openBid }: { placeId: string; id?: string; customer?: string; /** MESITA-8036: the bid ticket to open. */ open?: string }) {
  const m = useMonitorList(placeId, "vouchers", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { guestId } = useSession();
  const live = useQuery({ queryKey: ["business", "payments-state", guestId, placeId], queryFn: () => paymentsState(placeId) });
  const off = live.data?.vouchersLive === false;
  const toPayments = () => router.push(monitorHref(placeId, "payments") as Href);
  const a = !m.filtered && first ? vouchersAnalytics.safeParse(first.analytics) : null;
  const ticket = open ? voucherTicket(open, timezone, t, lng) : null;
  const refund = first ? noteIn(first.refund_note, lng) : null;
  const invoice = first ? (noteIn(first.invoice_note, lng) ?? noteIn(VOUCHER_INVOICE_LINE, lng) ?? VOUCHER_INVOICE_LINE.en) : "";

  return (
    <MonitorPage
      tab="vouchers"
      {...m.pageProps}
      onRefresh={() => {
        m.pageProps.onRefresh();
        void queryClient.invalidateQueries({ queryKey: bidsKeys.full(guestId, placeId) });
      }}
      // MESITA-8036: the bids live here, over the vouchers; a link to one voucher or one guest shows the vouchers alone.
      above={m.filtered ? null : <BidsPanel key={openBid ?? ""} placeId={placeId} openId={openBid} />}
    >
      {first ? (
        off && !m.filtered && rows.length === 0 ? (
          <MonitorCard>
            <View style={styles.off}>
              <Text role="label" style={styles.center}>
                {t("monitor.offVouchers")}
              </Text>
              <Pressable accessibilityRole="button" onPress={toPayments} style={({ pressed }) => [styles.turnOn, pressed && styles.pressed]}>
                <Icon name="dollar-sign" size={16} color={colors.onBusiness} />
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
                  { label: "Vouchers sold", value: count(a.data.vouchers), note: t("monitor.note.vouchersSold") },
                  {
                    label: "Guests paid",
                    value: money(a.data.paid_cents, first.currency),
                    note: a.data.place_cents === undefined ? t("monitor.note.guestsPaid") : t("monitor.note.guestsPaidYouGot", { amount: money(a.data.place_cents, first.currency) }),
                  },
                  { label: "Bonus given", value: money(a.data.bonus_cents, first.currency), note: t("monitor.note.bonusGiven") },
                  { label: "Refunded", value: money(a.data.refunded_cents, first.currency), note: t("monitor.note.refunded") },
                ]}
              />
            ) : null}
            <MonitorCard>
              {m.head}
              {m.banner}
              {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <PhoneRows rows={rows} describe={(r) => voucherRow(r, timezone, lng, m.accounts)} fresh={(r) => m.fresh.has(r.id)} onOpen={m.openRow} />}
              {m.foot}
            </MonitorCard>
          </>
        )
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<RowFace face={open.face} customer={open.customer} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<VoucherBadge name={voucherName(open.payload.voucher, voucherKind(open.payload.voucher_kind))} />}
          sub={when(open.at, timezone, lng)}
          figure={money(cents(open, "amount_cents"), open.currency)}
          lines={
            ticket
              ? []
              : [
                  { label: "Voucher", value: voucherName(open.payload.voucher, voucherKind(open.payload.voucher_kind)) },
                  { label: "Paid", value: money(cents(open, "amount_cents"), open.currency) },
                  { label: "Bonus", value: dash(cents(open, "bonus_cents"), open.currency) },
                  { label: "Refunded", value: dash(cents(open, "refunded_cents"), open.currency) },
                  { label: "Status", value: rowStatus("vouchers", open) },
                  ...accountLines(open.account),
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
              {accountLines(open.account).map((l) => (
                <View key={l.label} style={[styles.field, l.rule && styles.ruled]}>
                  <Text role="small" tone="muted">
                    {l.label}
                  </Text>
                  <Text role="small" tone="muted" style={styles.value}>
                    {l.value}
                  </Text>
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

/** One voucher as the web's phone row (MESITA-6550/6551): "#code · when"
 *  under the name, Paid and the status box on the right, then Voucher,
 *  Bonus, Refunded and ID. */
function voucherRow(r: MonitorRow, timezone: string, lng: string, accounts: number | undefined): PhoneRow {
  return {
    key: r.id,
    face: <RowFace face={r.face} customer={r.customer} />,
    name: r.guest ?? "Deleted guest",
    quiet: !r.customer,
    sub: guestLine(r.customer, when(r.at, timezone, lng)),
    main: money(cents(r, "amount_cents"), r.currency),
    status: { label: rowStatus("vouchers", r), tone: rowTicket("vouchers", r)?.color ?? "grey" },
    lines: [
      { label: "Voucher", value: voucherName(r.payload.voucher, voucherKind(r.payload.voucher_kind)) },
      { label: "Bonus", value: dash(cents(r, "bonus_cents"), r.currency), numeric: true },
      { label: "Refunded", value: dash(cents(r, "refunded_cents"), r.currency), numeric: true },
      ...accountRowLine(r, accounts),
      { label: "ID", value: shortId(r.id), mono: true },
    ],
  };
}

const styles = StyleSheet.create({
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

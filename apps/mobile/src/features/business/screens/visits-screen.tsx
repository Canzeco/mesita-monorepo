import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar, VisitBadge } from "@/components/badges";
import { DetailSheet, type DetailLine } from "@/components/detail-sheet";
import { Icon, type IconName } from "@/components/icon";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { colors, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { visitsAnalytics } from "../monitor/api";
import { cancelNote, cancelReason, cents, collectedCents, count, isSplit, money, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow, t: BusinessT): string {
  if (isSplit(row)) return money(cents(row, "shares_total_cents"), row.currency);
  if (cancelReason(row, t)) return row.payload.bill_cents == null ? t("monitor.noBill") : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? t("monitor.noBillYet") : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow) {
  const color = rowTicket("visits", row)?.color ?? "grey";
  return { label: isSplit(row) ? `Split · ${cents(row, "shares")}` : rowStatus("visits", row), tone: color };
}

const METHODS: { key: string; label: string; icon: IconName }[] = [
  { key: "card_cents", label: "Card", icon: "card" },
  { key: "outside_cents", label: "Cash", icon: "banknote" },
  { key: "credit_cents", label: "Credit", icon: "coins" },
];

/** MONITOR › VISITS (web visits/page.tsx + VisitRows): every visit, its
 *  status, its total and how it was paid; ?id= and ?customer= filter. */
export function VisitsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "visits", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const a = !m.filtered && first ? visitsAnalytics.safeParse(first.analytics) : null;
  return (
    <MonitorPage tab="visits" {...m.pageProps}>
      {first ? (
        <>
          {a?.success ? (
            <StatGrid
              stats={[
                { label: "Visits", value: count(a.data.visits) },
                { label: "Open now", value: count(a.data.open) },
                { label: "Guests who visited", value: count(a.data.guests) },
                { label: "Returning guests", value: count(a.data.returning) },
                { label: "Last 7 days", value: count(a.data.visits7d) },
                { label: "Last 30 days", value: count(a.data.visits30d) },
                { label: "Billed", value: money(a.data.billed_cents, first.currency), wide: true },
                { label: "Average bill", value: money(a.data.average_bill_cents, first.currency), wide: true },
                { label: "Tips", value: money(a.data.tips_cents, first.currency), wide: true },
              ]}
            />
          ) : null}
          <MonitorCard>
            {m.banner}
            {rows.length === 0 ? (
              <MonitorEmpty text={m.emptyText} />
            ) : (
              rows.map((row, i) => <VisitItem key={row.id} row={row} first={i === 0} fresh={m.fresh.has(row.id)} t={t} timezone={timezone} lng={lng} onOpen={() => m.openRow(row)} />)
            )}
            {m.older}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<VisitBadge status={status(open)} />}
          sub={[when(open.at, timezone, lng), open.payload.ticket ? `Ticket ${String(open.payload.ticket)}` : null].filter(Boolean).join(" · ")}
          figure={total(open, t)}
          struck={cancelReason(open, t) !== null}
          lines={breakdown(open, t)}
          actions={m.actions(open)}
          id={`Visit ${shortId(open.id)}`}
        />
      ) : null}
    </MonitorPage>
  );
}

/** The visit sheet's lines (web VisitBreakdown): split, cancelled, or paid. */
function breakdown(row: MonitorRow, t: BusinessT): DetailLine[] {
  const part = (k: string) => (cents(row, k) > 0 ? money(cents(row, k), row.currency) : "—");
  const cashback: DetailLine[] = cents(row, "cashback_cents") > 0 ? [{ label: "Cashback earned", value: part("cashback_cents"), muted: true }] : [];
  if (isSplit(row)) {
    return [
      { label: "Shares", value: String(cents(row, "shares")) },
      { label: "Tip", value: part("tip_cents") },
      ...cashback,
      { label: "Total", value: money(cents(row, "shares_total_cents"), row.currency), strong: true, rule: true },
    ];
  }
  const billed = row.payload.bill_cents != null;
  const bill = billed ? money(cents(row, "bill_cents"), row.currency) : "—";
  const why = cancelReason(row, t);
  if (why) {
    const note = cancelNote(row, t);
    return [
      { label: "Why", value: why },
      ...(note ? [{ label: "Note", value: note, muted: true }] : []),
      { label: "Bill", value: bill },
      { label: "Tip", value: part("tip_cents") },
      { label: "Collected", value: "Nothing", strong: true, rule: true },
    ];
  }
  return [
    { label: "Bill", value: bill },
    { label: "Tip", value: part("tip_cents") },
    ...(cents(row, "card_cents") > 0 ? [{ label: "Card", value: part("card_cents") }] : []),
    { label: "Cash", value: part("outside_cents") },
    { label: "Credit", value: part("credit_cents") },
    ...cashback,
    { label: "Total", value: billed ? money(collectedCents(row), row.currency) : "—", strong: true, rule: true },
  ];
}

/** One visit (the web's phone row): face · name and status · when and why ·
 *  the total, then how it was paid. */
function VisitItem({ row, first, fresh, t, timezone, lng, onOpen }: { row: MonitorRow; first: boolean; fresh: boolean; t: BusinessT; timezone: string; lng: string; onOpen: () => void }) {
  const why = cancelReason(row, t);
  const amount = isSplit(row) || row.payload.bill_cents != null;
  const paid = isSplit(row) || why ? [] : METHODS.filter((p) => cents(row, p.key) > 0);
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.row, !first && styles.divider, fresh && styles.fresh, pressed && styles.pressed]}>
      <View style={styles.top}>
        <GuestAvatar photo={row.customer ? (row.face?.avatar_url ?? null) : null} instagram={row.customer ? (row.face?.instagram ?? false) : false} size={32} />
        <View style={styles.flex}>
          <View style={styles.nameLine}>
            <Text role="label" numberOfLines={1} tone={row.customer ? "ink" : "muted"} style={styles.name}>
              {row.guest ?? "Deleted guest"}
            </Text>
            <VisitBadge status={status(row)} />
          </View>
          <Text role="caption" tone="muted">
            {[when(row.at, timezone, lng), why].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text role={amount ? "label" : "caption"} tone={amount && !why ? "ink" : "muted"} style={[styles.num, amount && why ? styles.struck : null]}>
          {total(row, t)}
        </Text>
      </View>
      {paid.length ? (
        <View style={styles.paid} accessibilityLabel={`Paid with ${paid.map((p) => `${p.label} ${money(cents(row, p.key), row.currency)}`).join(", ")}`}>
          {paid.map((p) => (
            <View key={p.key} style={styles.method}>
              <Icon name={p.icon} size={12} color={colors.muted} fill />
              <Text role="caption" tone="muted">
                {p.label}
              </Text>
              <Text role="caption" style={styles.num}>
                {money(cents(row, p.key), row.currency)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs, minHeight: 44 },
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  /** A row the place's channel just brought in (MESITA-6360). */
  fresh: { backgroundColor: colors.freshRow },
  flex: { flex: 1, minWidth: 0, gap: space.xs },
  nameLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  name: { flexShrink: 1 },
  num: { fontVariant: ["tabular-nums"], alignSelf: "flex-start" },
  struck: { textDecorationLine: "line-through" },
  paid: { flexDirection: "row", flexWrap: "wrap", columnGap: space.md, rowGap: 2, paddingLeft: 32 + space.md },
  method: { flexDirection: "row", alignItems: "center", gap: space.xs },
});

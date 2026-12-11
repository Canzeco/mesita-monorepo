import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { dateLocale, moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { LEDGER_KINDS, LEDGER_PERIODS, ledgerRowsOf, type Ledger, type LedgerKind, type LedgerPeriod, type LedgerRow } from "./ledger";

// PAYMENTS › THE FEE BREAKDOWN (MESITA-6649, design Option A "Ledger"; web
// payments/FeeLedger.tsx): Day · Week · Month, then what the place got and
// the headline line ("MX$0 Mesita fee on N of M payments this week"), the
// period table as one two-line row per kind plus Total, why bills and
// vouchers are free (a disclosure), and Every payment, each a two-line row
// (Payment · You get, then When · Guest paid · Stripe · Mesita) with All ·
// Bills · Vouchers · Bids. A free Mesita fee is the green "MX$0 · Gratis"
// box. Every number is the server's; Stripe's fee reads "—" until Stripe
// reported it.

const VOUCHER_PRICE_KEYS = new Set(["voucher_200", "voucher_1000", "voucher_5000"]);
const SHOWN = 30;

export function LedgerBox({ ledger, timezone, t, lng }: { ledger: Ledger; timezone: string; t: BusinessT; lng: string }) {
  const [period, setPeriod] = useState<LedgerPeriod>("week");
  const [kind, setKind] = useState<LedgerKind | "all">("all");
  const [why, setWhy] = useState(false);
  const money = (c: number) => moneyLabel(c, ledger.currency);
  const minus = (c: number) => (c === 0 ? money(0) : `−${money(c)}`);
  const p = ledger.periods[period];
  const total = p.total;
  const rows = ledgerRowsOf(ledger, period, kind);
  const shown = rows.slice(0, SHOWN);
  const free = `${money(0)} · ${t("ledger.free")}`;
  const when = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(dateLocale(lng, "en-US"), { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }).format(new Date(iso));
    } catch {
      return iso.slice(5, 16).replace("T", " ");
    }
  };
  const rowName = (r: LedgerRow) =>
    r.kind === "bill" ? t("ledger.row_bill") : r.kind === "bid" ? t("ledger.row_bid") : VOUCHER_PRICE_KEYS.has(r.voucher ?? "") ? t("ledger.row_voucher", { amount: money(r.paid_cents) }) : t("ledger.row_voucher", { amount: "" }).trim();
  const mesita = (c: number, bid: boolean) =>
    c === 0 && !bid ? (
      <StatusBox status={{ label: free, tone: "green" }} />
    ) : (
      <Text role="caption" tone="muted">{`${t("ledger.mesita")} ${minus(c)}${bid ? " (10%)" : ""}`}</Text>
    );

  return (
    <View style={styles.wrap}>
      <View accessibilityRole="tablist" style={styles.seg}>
        {LEDGER_PERIODS.map((k) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: period === k }} onPress={() => setPeriod(k)} style={[styles.segItem, period === k && styles.segOn]}>
            <Text role="label" tone={period === k ? "onInk" : "muted"}>{t(`ledger.period_${k}`)}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.card}>
        <View style={styles.head}>
          <Text role="strong" accessibilityRole="header">{t("ledger.title")}</Text>
          {total.count === 0 ? (
            <Text role="small" tone="muted">{t(`ledger.empty_${period}`)}</Text>
          ) : (
            <>
              <Text role="title">{money(total.net_cents)}</Text>
              <Text role="small" tone="muted">{t("ledger.youGot", { net: money(total.net_cents), sales: money(total.sales_cents) })}</Text>
              <View style={styles.line}>
                <StatusBox status={{ label: money(0), tone: "green" }} />
                <Text role="label" style={styles.flex}>{t(`ledger.headline_${period}`, { free: total.free_count, count: total.count })}</Text>
              </View>
            </>
          )}
        </View>
        {[...LEDGER_KINDS, "total" as const].map((k) => {
          const s = p[k];
          return (
            <View key={k} style={[styles.row, k === "total" && styles.rowTotal]}>
              <View style={styles.l1}>
                <Text role="label">{`${k === "total" ? t("ledger.total") : t(`ledger.kind_${k}`)} · ${s.count}`}</Text>
                <Text role="numeric">{money(s.net_cents)}</Text>
              </View>
              <View style={styles.l2}>
                <Text role="caption" tone="muted">{`${t("ledger.colSales")} ${money(s.sales_cents)}`}</Text>
                <Text role="caption" tone="muted">{`${t("ledger.stripe")} ${minus(s.stripe_fee_cents)}`}</Text>
                {k === "total" ? <Text role="caption" tone="muted">{`${t("ledger.mesita")} ${minus(s.mesita_fee_cents)}`}</Text> : mesita(s.mesita_fee_cents, k === "bid")}
              </View>
            </View>
          );
        })}
      </View>

      <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: why }} onPress={() => setWhy((o) => !o)} style={styles.head}>
          <Text role="label">{t("ledger.whyFree")}</Text>
        </Pressable>
        {why ? (
          <View style={styles.explain}>
            <Text role="small" tone="muted">{`${t("ledger.explainFreeTitle")} ${t("ledger.explainFree")}`}</Text>
            <Text role="small" tone="muted">{`${t("ledger.explainBidTitle")} ${t("ledger.explainBid")}`}</Text>
            <Text role="small" tone="muted">{`${t("ledger.explainStripeTitle")} ${t("ledger.explainStripe")}`}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.head}>
          <Text role="strong" accessibilityRole="header">{t("ledger.every")}</Text>
          <View style={styles.chips}>
            {(["all", ...LEDGER_KINDS] as const).map((k) => (
              <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: kind === k }} onPress={() => setKind(k)} style={[styles.chip, kind === k && styles.chipOn]}>
                <Text role="label" tone={kind === k ? "onInk" : "muted"}>{k === "all" ? t("ledger.filterAll") : t(`ledger.kind_${k}`)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {shown.length === 0 ? (
          <View style={styles.row}>
            <Text role="small" tone="muted">{t(`ledger.empty_${period}`)}</Text>
          </View>
        ) : (
          shown.map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={styles.l1}>
                <Text role="small" style={styles.flex} numberOfLines={1}>{r.refunded ? `${rowName(r)} · ${t("ledger.refunded")}` : rowName(r)}</Text>
                <Text role="numeric">{r.net_cents === null ? "—" : money(r.net_cents)}</Text>
              </View>
              <View style={styles.l2}>
                <Text role="caption" tone="muted">{when(r.at)}</Text>
                <Text role="caption" tone="muted">{`${t("ledger.colGuestPaid")} ${money(r.paid_cents)}`}</Text>
                <Text role="caption" tone="muted">{`${t("ledger.stripe")} ${r.stripe_fee_cents === null ? "—" : minus(r.stripe_fee_cents)}`}</Text>
                {mesita(r.mesita_fee_cents, r.kind === "bid")}
              </View>
            </View>
          ))
        )}
        <View style={[styles.row, styles.foot]}>
          {shown.length > 0 ? <Text role="caption" tone="muted">{t("ledger.showing", { shown: shown.length, count: kind === "all" ? Math.max(total.count, shown.length) : p[kind].count })}</Text> : null}
          {total.stripe_fee_missing > 0 ? <Text role="caption" tone="muted">{t("ledger.feePending", { count: total.stripe_fee_missing })}</Text> : null}
          <Text role="caption" tone="muted">{t("ledger.stripeExact")}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg },
  flex: { flex: 1 },
  seg: { flexDirection: "row", backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: 3 },
  segItem: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  segOn: { backgroundColor: colors.ink },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  head: { padding: space.lg, gap: space.sm },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.border, gap: space.xs },
  rowTotal: { backgroundColor: colors.fill },
  l1: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.sm },
  l2: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md, rowGap: space.xs },
  explain: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { minHeight: 44, paddingHorizontal: space.md, justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  foot: { backgroundColor: colors.fill },
});

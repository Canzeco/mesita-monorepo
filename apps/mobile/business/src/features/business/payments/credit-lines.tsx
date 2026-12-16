import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { businessColors as colors, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { bpsPct, fullDay, money, shortDay, type CreditLineView } from "./credit";
import { FreeRow } from "../components/settings-card";

/** One bar across the whole limit: a segment per live line, used in ink, a red cap past the limit. */
export function Bar({ lines, limitCents, outstandingCents }: { lines: CreditLineView[]; limitCents: number; outstandingCents: number }) {
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const shown =
    live.length > 20 ? [...live.slice(0, 19), live.slice(19).reduce((s, l) => ({ ...s, local_cents: s.local_cents + l.local_cents, used_cents: s.used_cents + l.used_cents }))] : live;
  const over = Math.max(outstandingCents - limitCents, 0);
  return (
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((l) => (
        <View key={l.id} style={[styles.segment, { flexGrow: l.local_cents }]}>
          <View style={[styles.used, { width: `${l.local_cents > 0 ? Math.min(100, (l.used_cents / l.local_cents) * 100) : 0}%` }]} />
        </View>
      ))}
      {over > 0 ? <View style={[styles.overCap, { flexGrow: over }]} /> : null}
    </View>
  );
}

function lineLabel(l: CreditLineView, t: BusinessT): string {
  if (l.kind === "legacy") return t("credit.table.legacy", { amount: money(l.local_cents, l.currency) });
  if (l.kind === "manual") return t("credit.table.manual", { amount: money(l.local_cents, l.currency) });
  return `${l.usd_cents !== null ? `${money(l.usd_cents, "USD")} = ` : ""}${money(l.local_cents, l.currency)}`;
}

export function LinesTable({ lines, t, lng }: { lines: CreditLineView[]; t: BusinessT; lng: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const history = lines.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended").reverse();
  if (live.length === 0 && history.length === 0) return null;
  const summary = live.length === 0 ? "History" : `${t("credit.table.lines", { count: live.length })}${history.length ? " · History" : ""}`;
  const row = (l: CreditLineView, inHistory: boolean) => {
    const expanded = open === l.id;
    const note = l.state === "ended" ? l.end_note : l.decision_note;
    const box: { label: string; tone: StatusTone } =
      l.state === "live" ? { label: "Live", tone: "green" } : l.state === "rejected" ? { label: "Not approved", tone: "red" } : l.state === "ended" ? { label: "Ended", tone: "grey" } : { label: "Withdrawn", tone: "grey" };
    const statusWord =
      l.state === "ended"
        ? t("credit.table.endedOn", { date: fullDay(l.ended_at, lng) })
        : l.state === "rejected"
          ? t("credit.table.notApprovedOn", { date: fullDay(l.decided_at, lng) })
          : t("credit.table.withdrawnOn", { date: fullDay(l.decided_at, lng) });
    const detail = inHistory
      ? t("credit.table.signedStatus", { date: fullDay(l.signed_at, lng), status: statusWord })
      : t("credit.table.signedUsed", { date: fullDay(l.signed_at, lng), amount: money(l.used_cents, l.currency) });
    const facts: [string, string][] = [
      ...(l.kind === "signed"
        ? [["Rate", l.fx_source === "identity" ? t("credit.table.noConversion") : t("credit.table.rateSent", { rate: l.fx_rate, currency: l.currency, date: shortDay(l.fx_date, lng) })] as [string, string]]
        : []),
      ["Terms", l.terms_version],
      ["Disclosed range", t("credit.table.range", { min: bpsPct(l.fee_min_bps), max: bpsPct(l.fee_max_bps) })],
      ...(l.signed_by_email ? [["Signed by", l.signed_by_email] as [string, string]] : []),
      ...(note ? [["Note", note] as [string, string]] : []),
    ];
    return (
      <View key={l.id} style={styles.lineRow}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? null : l.id)} style={styles.lineHead}>
          <Text role="small" tone="muted" style={[styles.seq, styles.num]}>
            {l.seq ?? "—"}
          </Text>
          <View style={styles.flex}>
            <View style={styles.titleRow}>
              <Text role={inHistory ? "small" : "label"} tone={inHistory ? "muted" : "ink"} style={styles.num}>
                {lineLabel(l, t)}
              </Text>
              <StatusBox status={box} />
            </View>
            <Text role="caption" tone="muted">
              {detail}
            </Text>
          </View>
          {inHistory ? null : (
            <View style={styles.left}>
              <Text role="label" style={styles.num}>
                {money(l.remaining_cents, l.currency)}
              </Text>
              <Text role="caption" tone="muted">
                {t("credit.table.left")}
              </Text>
            </View>
          )}
          <View style={expanded ? styles.flip : undefined}>
            <Icon name="chevron-down" size={16} color={colors.muted} />
          </View>
        </Pressable>
        {expanded ? (
          <View style={styles.facts}>
            {facts.map(([k, v]) => (
              <View key={k} style={styles.fact}>
                <Text role="caption" tone="muted" style={styles.factKey}>
                  {k}
                </Text>
                <Text role="caption" tone="muted" style={styles.flex}>
                  {v}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };
  return (
    <FreeRow style={styles.table}>
      <View style={styles.between}>
        <Text role="label">{summary}</Text>
        {live.length > 0 ? (
          <Text role="caption" tone="muted">
            {t("credit.linesOldestFirst")}
          </Text>
        ) : null}
      </View>
      {live.map((l) => row(l, false))}
      {history.map((l) => row(l, true))}
    </FreeRow>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flip: { transform: [{ rotate: "180deg" }] },
  num: { fontVariant: ["tabular-nums"] },
  bar: { marginTop: space.sm, height: 8, flexDirection: "row", gap: 2, borderRadius: 4, overflow: "hidden" },
  segment: { flexBasis: 0, minWidth: 4, backgroundColor: colors.fill, overflow: "hidden" },
  used: { height: "100%", backgroundColor: colors.ink },
  overCap: { flexBasis: 0, minWidth: 4, backgroundColor: colors.danger },
  table: { gap: space.sm, paddingBottom: space.sm },
  between: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
  lineRow: { borderTopWidth: 1, borderTopColor: colors.hairline },
  lineHead: { minHeight: 44, flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: space.md },
  seq: { width: 20 },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  left: { alignItems: "flex-end" },
  facts: { gap: 4, paddingLeft: 32, paddingBottom: space.md },
  fact: { flexDirection: "row", gap: space.md },
  factKey: { width: 110 },
});

import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space, weight } from "@/theme";

import type { BusinessT } from "../access/words";

// PAYMENTS › SWITCHES (MESITA-6726, the web's SwitchesTable from MESITA-6713,
// board V5): one list, each row a payment, its one-paragraph explanation,
// Mesita's fee and its switch. Rows, in this order: Bill (`pay_cards`),
// Voucher - Small, Voucher - Big, Bid (with its flag). Settings only, never
// money totals. `preview`: every switch locked, a lock in its knob (the end
// of the not-onboarded steps). Presentational: the owner of the state passes
// each row's switch.

export type PaymentKind = "bill" | "voucher" | "bid";

export type SwitchRow = {
  key: string;
  kind: PaymentKind;
  /** The product name, English everywhere. */
  name: string;
  /** A voucher's bonus, e.g. "+10%". */
  bonus?: string | null;
  explanation: string;
  /** Mesita's fee in basis points; null when the server sent none. */
  feeBps: number | null;
  on: boolean;
  locked: boolean;
  saving?: boolean;
  onToggle?: () => void;
};

export const PAYMENT_NAMES = { bill: "Bill", small: "Voucher - Small", big: "Voucher - Big", bid: "Bid" } as const;

const MARK: Record<PaymentKind, { icon: IconName; bg: string }> = {
  bill: { icon: "receipt", bg: colors.ink },
  voucher: { icon: "ticket", bg: colors.statusGreenInk },
  bid: { icon: "hand-coins", bg: colors.statusBlueInk },
};

const bpsPct = (bps: number) => `${bps / 100}%`;

export function SwitchesList({ rows, t, preview = false }: { rows: SwitchRow[]; t: BusinessT; preview?: boolean }) {
  return (
    <View>
      {rows.map((r, i) => (
        <View key={r.key} style={[styles.row, i > 0 && styles.rule]}>
          <View style={styles.top}>
            <View style={[styles.mark, { backgroundColor: MARK[r.kind].bg }]}>
              <Icon name={MARK[r.kind].icon} size={20} color={colors.onInk} />
            </View>
            <View style={styles.flex}>
              <View style={styles.nameRow}>
                <Text role="strong">{r.name}</Text>
                {r.bonus ? (
                  <View style={styles.bonus}>
                    <Text role="caption" tone="statusGreenInk" style={styles.bold}>
                      {r.bonus}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            {r.saving ? (
              <Text role="caption" tone="muted">
                {t("offers.saving")}
              </Text>
            ) : null}
            {preview ? (
              <View accessible accessibilityLabel={`${r.name}: ${t("offers.lockedUntil")}`} style={styles.lockKnob}>
                <View style={styles.knob}>
                  <Icon name="lock" size={12} color={colors.muted} strokeWidth={2.5} />
                </View>
              </View>
            ) : (
              <Switch on={r.on} pending={r.locked} onPress={() => r.onToggle?.()} label={`${r.name}: ${r.on ? "on" : "off"}`} />
            )}
          </View>
          <Text role="small" tone="muted">
            {r.explanation}
          </Text>
          <View style={styles.feeRow}>
            <Text role="caption" tone="muted">
              {t("offers.colFee")}
            </Text>
            {r.feeBps === null ? (
              <Text role="caption" tone="muted">
                —
              </Text>
            ) : (
              <View style={[styles.fee, r.feeBps === 0 && styles.free]}>
                <Text role="caption" tone={r.feeBps === 0 ? "statusGreenInk" : "ink"} style={styles.bold}>
                  {r.feeBps === 0 ? t("offers.feeFree") : bpsPct(r.feeBps)}
                </Text>
              </View>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.lg },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.md },
  flex: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  bonus: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.statusGreen },
  bold: { fontWeight: weight.bold },
  feeRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  fee: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full, backgroundColor: colors.fill },
  free: { backgroundColor: colors.statusGreen },
  lockKnob: { width: 48, height: 28, justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  knob: { position: "absolute", left: 2, width: 24, height: 24, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.paper },
});

import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space, weight } from "@/theme";

import type { BusinessT } from "../access/words";
import { FreeRow } from "../components/settings-card";

// PAYMENTS › SWITCHES (MESITA-6726, the web's SwitchesTable from MESITA-6713,
// board V5): one list, each row a payment, its one-paragraph explanation,
// Mesita's fee and its switch (Pay Bill: an Always on pill, never a switch,
// MESITA-7661). Rows, in this order: Bill (`cash_payments`),
// Voucher - Small, Voucher - Medium, Voucher - Big, Bid (with its flag). Settings only, never
// money totals. Special Small and Special Big (MESITA-7726, the web's rows)
// sit after Big when the server sent them: never a switch, a pill with how
// many are left, and no Mesita fee line. Presentational: the owner of the state passes each row's
// switch.

type PaymentKind = "bill" | "voucher" | "bid";

export type SwitchRow = {
  key: string;
  kind: PaymentKind;
  /** The product name, English everywhere. */
  name: string;
  /** A voucher's bonus, e.g. "+5%". */
  bonus?: string | null;
  explanation: string;
  /** A second, quieter line under the explanation. */
  note?: string | null;
  /** A grey padlock pill drawn in place of the switch (Pay Bill's Always on). */
  status?: string | null;
  /** The pill's look: `always` (default: grey, a padlock), and a Special
   *  row's (MESITA-7726): `stock` (green), `paused` (amber), `stopped` (grey). */
  statusTone?: "always" | "stock" | "paused" | "stopped";
  /** MESITA-7726: a Special row has no Mesita fee line (its explanation
   *  names the two shares). */
  noFee?: boolean;
  /** Mesita's fee in basis points; null when the server sent none. */
  feeBps: number | null;
  on: boolean;
  locked: boolean;
  saving?: boolean;
  onToggle?: () => void;
};

export const PAYMENT_NAMES = { bill: "Bill", small: "Voucher - Small", medium: "Voucher - Medium", big: "Voucher - Big", bid: "Bid" } as const;

const MARK: Record<PaymentKind, { icon: IconName; bg: string }> = {
  bill: { icon: "receipt", bg: colors.ink },
  voucher: { icon: "ticket", bg: colors.statusGreenInk },
  bid: { icon: "hand-coins", bg: colors.statusBlueInk },
};

export const feePct = (bps: number) => `${bps / 100}%`;

export function SwitchesList({ rows, t }: { rows: SwitchRow[]; t: BusinessT }) {
  return (
    <View>
      {rows.map((r) => (
        <FreeRow key={r.key} style={styles.row}>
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
            {r.status ? (
              <View style={[styles.status, r.statusTone === "stock" && styles.stock, r.statusTone === "paused" && styles.paused]}>
                {(r.statusTone ?? "always") === "always" ? <Icon name="lock" size={12} color={colors.muted} /> : null}
                <Text role="caption" tone={r.statusTone === "stock" ? "statusGreenInk" : r.statusTone === "paused" ? "statusAmberInk" : "muted"} style={[styles.bold, styles.num]}>
                  {r.status}
                </Text>
              </View>
            ) : (
              <Switch on={r.on} pending={r.locked} onPress={() => r.onToggle?.()} label={`${r.name}: ${r.on ? "on" : "off"}`} />
            )}
          </View>
          <Text role="small" tone="muted">
            {r.explanation}
          </Text>
          {r.note ? (
            <Text role="caption" tone="muted">
              {r.note}
            </Text>
          ) : null}
          {r.noFee ? null : (
          <View style={styles.feeRow}>
            <Text role="small" tone="muted">
              {t("offers.colFee")}
            </Text>
            {r.feeBps === null ? (
              <Text role="caption" tone="muted">
                —
              </Text>
            ) : (
              <View style={[styles.fee, r.feeBps === 0 && styles.free]}>
                <Text role="caption" tone={r.feeBps === 0 ? "statusGreenInk" : "ink"} style={styles.bold}>
                  {r.feeBps === 0 ? t("offers.feeFree") : feePct(r.feeBps)}
                </Text>
              </View>
            )}
          </View>
          )}
        </FreeRow>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.md },
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.xl },
  flex: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  bonus: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.statusGreen },
  bold: { fontWeight: weight.bold },
  feeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.lg },
  status: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, backgroundColor: colors.fill },
  stock: { backgroundColor: colors.statusGreen },
  paused: { backgroundColor: colors.statusAmber },
  num: { fontVariant: ["tabular-nums"] },
  fee: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full, backgroundColor: colors.fill },
  free: { backgroundColor: colors.statusGreen },
});

import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import type { PartnerEarn } from "../partners";

import { Panel, StepMark } from "./partners-parts";

// REFERRALS › HOW IT WORKS (Pato, MESITA-7142), the first step: three lines,
// then what one code earns today. The amounts are the server's, from the
// live prices; with none read the table is left out.

const STEPS = [
  { title: "mePartners.howCode", line: "mePartners.howCodeLine" },
  { title: "mePartners.howShare", line: "mePartners.howShareLine" },
  { title: "mePartners.howEarn", line: "mePartners.howEarnLine" },
] as const;

export function HowTab({ earns: every, action }: { earns: PartnerEarn[]; action: { label: string; onPress: () => void } | null }) {
  const t = useT();
  // MESITA-7700: Premier off, no row says what a Premier sale earns.
  const premierOn = useCapabilities().premier;
  const earns = premierOn ? every : every.filter((e) => e.bought !== "pro");
  return (
    <>
      <View style={styles.steps}>
        {STEPS.map((step, i) => (
          <View key={step.title} style={styles.step}>
            <StepMark n={i + 1} />
            <View style={styles.words}>
              <Text role="strong">{t(step.title)}</Text>
              <Text role="small" tone="muted">{t(step.line)}</Text>
            </View>
          </View>
        ))}
      </View>
      {earns.length > 0 ? (
        <Panel title={t("mePartners.earnsTitle")} testID="partners-earns">
          <View style={styles.row}>
            <Text role="caption" tone="muted" style={styles.what}>{t("mePartners.earnsWhat")}</Text>
            <Text role="caption" tone="muted" style={styles.cell}>{t("mePartners.earnsPays")}</Text>
            <Text role="caption" tone="muted" style={styles.cell}>{t("mePartners.earnsYou")}</Text>
          </View>
          {earns.map((e) => (
            <View key={e.bought} style={[styles.row, styles.line]}>
              <Text role="label" style={styles.what}>{t(e.bought === "pro" ? "mePartners.earnsPremier" : "mePartners.earnsAdd")}</Text>
              <Text role="label" tone="muted" style={styles.cell}>{moneyLabel(e.pays_cents, e.currency.toUpperCase())}</Text>
              <Text role="numeric" style={styles.cell}>{moneyLabel(e.earns_cents, e.currency.toUpperCase())}</Text>
            </View>
          ))}
        </Panel>
      ) : null}
      <Text role="small" tone="muted">{t("mePartners.howBest")}</Text>
      {action ? <Button testID="partners-how-next" label={action.label} onPress={action.onPress} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  steps: { gap: space.lg, paddingVertical: space.sm },
  step: { flexDirection: "row", gap: space.md },
  words: { flex: 1, gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  line: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md },
  what: { flex: 1.5 },
  cell: { flex: 1, textAlign: "right" },
});

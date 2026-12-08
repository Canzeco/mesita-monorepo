import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import type { PartnerStanding } from "../partners";

import { FailedLine, Panel, parts, SoonPill, StepMark, type TabMode } from "./partners-parts";

// REFERRALS › EXPLANATION (MESITA-6341): what the program is. The deal, the
// three steps in the order Setup numbers them, what earns and what to know.
// It draws the same in every state; only the pill, the failed line and the
// button into Setup change.

/** The worked example's plan: Max, a year, US$999. A code takes 10% off,
 *  rounded half up like the server; the referrer earns 30% of what is paid. */
const EXAMPLE_LIST_CENTS = 99_900;
const EXAMPLE_PAYS_CENTS = Math.round(EXAMPLE_LIST_CENTS * 0.9);
const EXAMPLE_EARN_CENTS = Math.round(EXAMPLE_PAYS_CENTS * 0.3);

export function ExplainTab({
  mode,
  standing,
  onRetry,
  onSetup,
}: {
  mode: TabMode;
  /** The standing once the program answers on; null otherwise. */
  standing: PartnerStanding | null;
  onRetry: () => void;
  onSetup: () => void;
}) {
  const t = useT();
  const steps = [t("mePartners.stepCode"), t("mePartners.stepStripe"), t("mePartners.stepShare")];
  const earns: [string, boolean][] = [
    [t("mePartners.earnsAdd"), true],
    [t("mePartners.earnsPlan"), true],
    [t("mePartners.earnsUpgrade"), true],
    [t("mePartners.earnsRenewal"), true],
    [t("mePartners.earnsOther"), false],
  ];
  const canSetUp = mode === "on" && standing !== null && !standing.deactivated && standing.code?.status !== "active";

  return (
    <>
      <Panel testID="partners-deal">
        {mode === "error" ? <FailedLine text={t("mePartners.checkFailed")} onRetry={onRetry} /> : null}
        {mode === "off" ? <SoonPill /> : null}
        <Text role="heading">{t("mePartners.headline")}</Text>
        <View style={styles.numbers}>
          <View style={styles.number} testID="partners-discount">
            <Text role="caption" tone="muted">{t("mePartners.placeGets")}</Text>
            <Text role="title">10%</Text>
          </View>
          <View style={[styles.number, styles.numberRight]} testID="partners-commission">
            <Text role="caption" tone="muted">{t("mePartners.youEarn")}</Text>
            <Text role="title">30%</Text>
          </View>
        </View>
        <Text role="small" tone="muted" testID="partners-example">
          {t("mePartners.example", {
            price: moneyLabel(EXAMPLE_LIST_CENTS, "usd"),
            pays: moneyLabel(EXAMPLE_PAYS_CENTS, "usd"),
            earn: moneyLabel(EXAMPLE_EARN_CENTS, "usd"),
          })}
        </Text>
      </Panel>

      {canSetUp ? <Button testID="partners-set-up" label={t("mePartners.setupCta")} onPress={onSetup} /> : null}

      <Panel title={t("mePartners.howTitle")}>
        {steps.map((step, i) => (
          <View key={step} style={styles.step}>
            <StepMark n={i + 1} />
            <Text role="small" style={styles.stepText}>{step}</Text>
          </View>
        ))}
      </Panel>

      <Panel title={t("mePartners.earnsTitle")} testID="partners-earns">
        <Text role="small" tone="muted">{t("mePartners.earnsLine")}</Text>
        {earns.map(([label, yes]) => (
          <View key={label} style={[parts.line, parts.between]}>
            <Text role="small" style={parts.grow}>{label}</Text>
            <Text role="label" tone={yes ? "ink" : "muted"}>{yes ? t("mePartners.yes") : t("mePartners.no")}</Text>
          </View>
        ))}
      </Panel>

      <Panel title={t("mePartners.goodTitle")}>
        <Text role="small">{t("mePartners.goodCode")}</Text>
        <Text role="small">{t("mePartners.goodRefund")}</Text>
        <Text role="small">{t("mePartners.fineprint")}</Text>
      </Panel>
    </>
  );
}

const styles = StyleSheet.create({
  numbers: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  number: { flex: 1, paddingVertical: space.md, gap: space.xs },
  numberRight: { borderLeftWidth: 1, borderColor: colors.border, paddingLeft: space.lg },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  stepText: { flex: 1, paddingTop: 2 },
});

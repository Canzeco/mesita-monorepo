import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import type { PartnerStanding } from "../partners";

import { FailedLine, Panel, parts, SoonPill, StepMark, type TabMode } from "./partners-parts";

// REFERRALS › EXPLANATION (MESITA-6341; made clearer in MESITA-6510, Pato:
// "make this clearer"): a big "Earn 50%" (30% until MESITA-6526), the worked example as a receipt
// that ends in a pink "You earn" band, the three steps with their lead words
// bold, what pays as check marks, then Good to know and Set up my code. It
// draws the same in every state; only the pill, the failed line and the
// button into Setup change.

/** The worked example's plan: Premier, a year, US$120 (MESITA-6696). A code
 *  takes 10% off (US$108), rounded half up like the server; the referrer earns
 *  50% of what is paid, US$54 (MESITA-6526, MESITA-6698). */
const EXAMPLE_LIST_CENTS = 120_00;
const EXAMPLE_PAYS_CENTS = Math.round(EXAMPLE_LIST_CENTS * 0.9);
const EXAMPLE_OFF_CENTS = EXAMPLE_LIST_CENTS - EXAMPLE_PAYS_CENTS;
const EXAMPLE_EARN_CENTS = Math.round(EXAMPLE_PAYS_CENTS * 0.5);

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
  const steps: [string, string][] = [
    [t("mePartners.stepCodeLead"), t("mePartners.stepCodeRest")],
    [t("mePartners.stepStripeLead"), t("mePartners.stepStripeRest")],
    [t("mePartners.stepShareLead"), t("mePartners.stepShareRest")],
  ];
  // MESITA-6698: only a place's first Premier purchase pays the referrer.
  const pays = [t("mePartners.earnsPlan")];
  const canSetUp = mode === "on" && standing !== null && !standing.deactivated && standing.code?.status !== "active";

  return (
    <>
      <View style={styles.deal} testID="partners-deal">
        {mode === "error" ? <FailedLine text={t("mePartners.checkFailed")} onRetry={onRetry} /> : null}
        {mode === "off" ? <SoonPill /> : null}
        <Text role="hero">
          {t("mePartners.earn")} <Text role="hero" tone="referralsAccent">50%</Text>
        </Text>
        <Text role="body" tone="muted">{t("mePartners.lead")}</Text>
      </View>

      <Panel testID="partners-example">
        <Text role="label" tone="muted">{t("mePartners.exampleTitle")}</Text>
        <View style={parts.between}>
          <Text role="small" style={parts.grow}>{t("mePartners.exampleList")}</Text>
          <Text role="small">{moneyLabel(EXAMPLE_LIST_CENTS, "usd")}</Text>
        </View>
        <View style={parts.between}>
          <Text role="small" style={parts.grow}>{t("mePartners.exampleOff")}</Text>
          <Text role="small" tone="muted">−{moneyLabel(EXAMPLE_OFF_CENTS, "usd")}</Text>
        </View>
        <View style={[parts.between, styles.total]}>
          <Text role="label" style={parts.grow}>{t("mePartners.examplePays")}</Text>
          <Text role="label">{moneyLabel(EXAMPLE_PAYS_CENTS, "usd")}</Text>
        </View>
        <View style={[parts.between, styles.band]}>
          <Text role="label" tone="referralsBandInk" style={parts.grow}>{t("mePartners.exampleEarn")}</Text>
          <Text role="figure" tone="referralsBandFigure">{moneyLabel(EXAMPLE_EARN_CENTS, "usd")}</Text>
        </View>
      </Panel>

      <Panel title={t("mePartners.howTitle")}>
        {steps.map(([lead, rest], i) => (
          <View key={lead} style={styles.step}>
            <StepMark n={i + 1} />
            <Text role="small" style={styles.stepText}>
              <Text role="label">{lead}</Text> {rest}
            </Text>
          </View>
        ))}
      </Panel>

      <Panel title={t("mePartners.paysTitle")} testID="partners-earns">
        {pays.map((label) => (
          <View key={label} style={styles.check}>
            <Icon name="check" size={18} strokeWidth={2.4} color={colors.good} />
            <Text role="small" style={parts.grow}>{label}</Text>
          </View>
        ))}
        <View style={[styles.check, styles.total]}>
          <Icon name="x" size={18} strokeWidth={2.4} color={colors.muted} />
          <Text role="small" tone="muted" style={parts.grow}>{t("mePartners.earnsNot")}</Text>
        </View>
      </Panel>

      <Panel title={t("mePartners.goodTitle")}>
        <Text role="small" tone="muted">{t("mePartners.goodCode")}</Text>
        <Text role="small" tone="muted">{t("mePartners.goodRefund")}</Text>
        <Text role="small" tone="muted">{t("mePartners.fineprint")}</Text>
      </Panel>

      {canSetUp ? <Button testID="partners-set-up" label={t("mePartners.setupCta")} onPress={onSetup} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  /** The deal sits on the page, not in a card: the pill, then the big line. */
  deal: { gap: space.sm, paddingHorizontal: space.xs },
  total: { borderTopWidth: 1, borderColor: colors.border, paddingTop: space.md },
  band: { backgroundColor: colors.referralsBand, borderRadius: radius.xl, paddingVertical: space.md, paddingHorizontal: space.md },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  stepText: { flex: 1, paddingTop: 2 },
  check: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 28 },
});

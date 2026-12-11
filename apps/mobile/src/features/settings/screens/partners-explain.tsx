import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space, text, weight } from "@/theme";

import type { PartnerStanding } from "../partners";

import { FailedLine, SoonPill, StepMark, type TabMode } from "./partners-parts";

// REFERRALS › HOW IT WORKS (MESITA-6341; cleaner in MESITA-6724, Pato:
// "make this page cleaner and clearer", built from the canvas he approved):
// the deal in one black box, the worked example as three rows ending in a big
// "You earn", the three steps on one line each, then Get your code and one
// small line on how the money arrives. No pink. It draws the same in every
// state; only the pill, the failed line and the button change.

/** The worked example's plan: Premier, a year, US$120 (MESITA-6696). A code
 *  takes 10% off (US$108), rounded half up like the server; the referrer earns
 *  50% of what is paid, US$54 (MESITA-6526, MESITA-6698). */
const EXAMPLE_LIST_CENTS = 120_00;
const EXAMPLE_PAYS_CENTS = Math.round(EXAMPLE_LIST_CENTS * 0.9);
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
  const canSetUp = mode === "on" && standing !== null && !standing.deactivated && standing.code?.status !== "active";

  return (
    <>
      {mode === "error" ? <FailedLine text={t("mePartners.checkFailed")} onRetry={onRetry} /> : null}
      {mode === "off" ? <SoonPill /> : null}

      <View style={styles.deal} testID="partners-deal">
        <Text role="label" tone="onInkSoft">{t("mePartners.heroEyebrow")}</Text>
        <Text style={styles.earn} tone="onInk">{t("mePartners.earn")} 50%</Text>
        <Text role="body" tone="onInkSoft">{t("mePartners.lead")}</Text>
      </View>

      <View style={styles.example} testID="partners-example">
        <View style={styles.row}>
          <Text role="body" tone="muted" style={styles.grow}>{t("mePartners.exampleList")}</Text>
          <Text role="strong">{moneyLabel(EXAMPLE_LIST_CENTS, "usd")}</Text>
        </View>
        <View style={styles.row}>
          <Text role="body" tone="muted" style={styles.grow}>{t("mePartners.examplePays")}</Text>
          <Text role="strong">{moneyLabel(EXAMPLE_PAYS_CENTS, "usd")}</Text>
        </View>
        <View style={[styles.row, styles.last]}>
          <Text role="strong" style={styles.grow}>{t("mePartners.exampleEarn")}</Text>
          <Text style={styles.earned}>{moneyLabel(EXAMPLE_EARN_CENTS, "usd")}</Text>
        </View>
      </View>

      <View style={styles.steps}>
        {steps.map(([lead, rest], i) => (
          <View key={lead} style={styles.step}>
            <StepMark n={i + 1} />
            <Text role="body" style={styles.grow}>
              <Text role="strong">{lead}</Text>
              {rest ? <Text role="body" tone="muted">{` ${rest}`}</Text> : null}
            </Text>
          </View>
        ))}
      </View>

      {canSetUp ? <Button testID="partners-set-up" label={t("mePartners.setupCta")} onPress={onSetup} /> : null}
      <Text role="caption" tone="muted" style={styles.fine}>{t("mePartners.fineprint")}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  /** The deal: one black box, the 50% big. */
  deal: { gap: space.xs, padding: space.lg, borderRadius: radius.panel, backgroundColor: colors.meHero },
  earn: { ...text["5xl"], fontWeight: weight.bold, letterSpacing: -1.5 },
  /** The example: three rows on a hairline card, the last one the answer. */
  example: { paddingHorizontal: space.lg, paddingVertical: space.xs, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: "row", alignItems: "center", minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  last: { minHeight: 56, borderBottomWidth: 0 },
  earned: { ...text["3xl"], fontWeight: weight.bold, letterSpacing: -0.5, color: colors.ink },
  grow: { flex: 1 },
  steps: { gap: space.md, paddingHorizontal: space.xs },
  step: { flexDirection: "row", alignItems: "center", gap: space.md },
  fine: { textAlign: "center" },
});

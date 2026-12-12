import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import type { PlacePayments } from "./api";
import { bpsPct } from "./credit";
import type { OnboardSteps, StepStatus } from "./onboarding";

// THE NOT-ONBOARDED VIEW (web-business payments/OnboardingView, MESITA-6353):
// a place that never held an approved credit line sells nothing yet, so
// Payments shows How it works, the Progress card and the three steps. The
// rows inside the steps are the management view's own (the Stripe card,
// CreditBox's Agreement and Credit line rows), passed in as slots.

const STATUS: Record<StepStatus, { label: string; tone: StatusTone }> = {
  done: { label: "Done", tone: "green" },
  open: { label: "To do", tone: "blue" },
  locked: { label: "Locked", tone: "grey" },
  unknown: { label: "Couldn't check", tone: "grey" },
  review: { label: "Waiting on Mesita", tone: "amber" },
  rejected: { label: "Not approved", tone: "red" },
  accept: { label: "Approved", tone: "amber" },
};
const BAR: Record<StepStatus, string> = {
  done: colors.statusGreenInk,
  open: colors.statusBlueInk,
  locked: colors.fill,
  unknown: colors.muted,
  review: colors.statusAmberInk,
  rejected: colors.statusRedInk,
  accept: colors.statusAmberInk,
};

export const STEPS = [
  { n: 1, key: "stripe", short: "Stripe", title: "Connect Stripe" },
  { n: 2, key: "account", short: "Credit Account", title: "Open the Credit Account" },
  { n: 3, key: "line", short: "Credit line", title: "Request your first credit line" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

/** The step that asks for something now, or null. */
export function currentStep(steps: OnboardSteps): StepKey | null {
  for (const s of STEPS) {
    const status = steps[s.key];
    if (status === "done") continue;
    return status === "open" || status === "review" || status === "rejected" || status === "accept" ? s.key : null;
  }
  return null;
}

const VOUCHERS = [
  { key: "voucher_200", name: "Small" },
  { key: "voucher_5000", name: "Big" },
] as const;

/** HOW IT WORKS: why a place wants this. Every number is the server's.
 *  THE PLUM CARD (MESITA-6668, Pato: "ship B"), as on the web: the eyebrow,
 *  the title and one line; the three vouchers as white tiles; one closing
 *  line, the fee in bold. */
export function HowItWorks({ data, t }: { data: PlacePayments; t: BusinessT }) {
  const lines = VOUCHERS.flatMap((v) => {
    const line = data.catalog[v.key];
    return line && line.price_cents > 0 ? [{ ...v, line, bps: Math.round((line.bonus_cents * 10000) / line.price_cents) }] : [];
  });
  const waitSec = lines.find((l) => l.line.bonus_after_sec != null)?.line.bonus_after_sec ?? null;
  const hours = waitSec != null ? Math.max(1, Math.round(waitSec / 3600)) : null;
  const feeBps = data.feeBps ?? data.creditCatalog?.fee.fee_bps ?? null;
  const fee = feeBps != null ? t("onboard.how.fee.title", { pct: bpsPct(feeBps) }) : null;
  const rest = [hours != null ? t("onboard.how.wait.title", { count: hours }) : t("onboard.how.wait.titleLater"), t("onboard.how.refund.title")];
  return (
    <View style={styles.plum}>
      <View style={styles.gap6}>
        <Text role="tag" tone="onHowPlumSoft">
          {t("onboard.how.eyebrow")}
        </Text>
        <Text role="title" tone="onHowPlum" accessibilityRole="header">
          {t("onboard.how.title")}
        </Text>
        <Text role="body" tone="onHowPlumSoft">
          {t("onboard.how.lead")}
        </Text>
      </View>
      {lines.length > 0 ? (
        <View style={styles.tiles}>
          {lines.map((l) => (
            <View key={l.key} style={styles.tile}>
              <Text role="label" tone="howTileMuted">
                {l.name}
              </Text>
              <Text role="hero" style={styles.num}>
                +{bpsPct(l.bps)}
              </Text>
              <Text role="small" tone="howTileMuted" style={styles.num}>
                {t("onboard.how.vouchers.pays", { pays: moneyLabel(l.line.price_cents, data.currency) })}
                {"\n"}
                {t("onboard.how.vouchers.gets", { gets: moneyLabel(l.line.credit_cents, data.currency) })}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text role="small" tone="onHowPlumSoft">
        {fee ? (
          <Text role="strong" tone="onHowPlum">
            {fee}
          </Text>
        ) : null}
        {rest.map((x, i) => `${fee || i > 0 ? " · " : ""}${x}`).join("")}
      </Text>
    </View>
  );
}

/** The three steps as one path, and the one next action in a sentence. */
export function Progress({ steps, current, t }: { steps: OnboardSteps; current: StepKey | null; t: BusinessT }) {
  const done = STEPS.filter((s) => steps[s.key] === "done").length;
  const at = STEPS.find((s) => s.key === current);
  const next = steps.complete
    ? t("onboard.next.done")
    : current === "line" && steps.line === "accept"
      ? t("onboard.next.accept")
    : current === "line" && steps.line === "review"
      ? t("onboard.next.review")
      : current === "line" && steps.line === "rejected"
        ? t("onboard.next.rejected")
        : current
          ? t(`onboard.next.${current}`)
          : t("onboard.next.unknown");
  return (
    <View style={styles.card}>
      <View style={styles.gap2}>
        <Text role="tag" tone="muted">
          {steps.complete ? t("onboard.progressDone") : t("onboard.progress", { n: at?.n ?? Math.min(done + 1, 3) })}
        </Text>
        <Text role="strong">{next}</Text>
      </View>
      <View style={styles.strip}>
        {STEPS.map((s) => (
          <View key={s.key} style={styles.stripStep} accessible accessibilityLabel={`${s.n} · ${s.short}: ${STATUS[steps[s.key]].label}`}>
            <View style={[styles.stripBar, { backgroundColor: BAR[steps[s.key]] }]} />
            <Text role="caption" tone={s.key === current ? "ink" : "muted"} style={styles.bold}>
              {s.n} · {s.short}
            </Text>
            <Text role="caption" tone="muted">
              {STATUS[steps[s.key]].label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** One step's card: its number (a tick when done, a lock when locked), name,
 *  status and line, then its row; an ink border while it is the one asking. */
export function StepCard({ n, title, line, status, current, children }: { n: number; title: string; line: string; status: StepStatus; current: boolean; children?: ReactNode }) {
  const quiet = status === "locked" || status === "unknown";
  return (
    <View style={[styles.card, current && styles.current]}>
      <View style={styles.point}>
        <View style={[styles.mark, status === "done" && styles.markDone]}>
          {status === "done" ? (
            <Icon name="check" size={20} color={colors.onBusiness} />
          ) : status === "locked" ? (
            <Icon name="lock" size={20} color={colors.muted} />
          ) : (
            <Text role="strong" tone={quiet ? "muted" : "ink"}>
              {n}
            </Text>
          )}
        </View>
        <View style={[styles.flex, styles.gap2]}>
          <View style={styles.titleRow}>
            <Text role="strong" tone={quiet ? "muted" : "ink"} accessibilityRole="header" accessibilityLabel={`Step ${n}: ${title}`}>
              {title}
            </Text>
            <StatusBox status={STATUS[status]} />
          </View>
          <Text role="small" tone="muted">
            {line}
          </Text>
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg, padding: 20, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  current: { borderColor: colors.ink },
  gap2: { gap: 4 },
  gap6: { gap: 6 },
  plum: { gap: space.lg, padding: 20, borderRadius: 22, backgroundColor: colors.howPlum },
  tiles: { gap: space.md },
  tile: { gap: 10, paddingHorizontal: 20, paddingVertical: 18, borderRadius: 18, backgroundColor: colors.onHowPlum },
  flex: { flex: 1, minWidth: 0 },
  point: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  mark: { width: 36, height: 36, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  markDone: { backgroundColor: colors.business },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "600" },
  strip: { flexDirection: "row", gap: space.sm },
  stripStep: { flex: 1, gap: 6 },
  stripBar: { height: 6, borderRadius: 3 },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm },
});

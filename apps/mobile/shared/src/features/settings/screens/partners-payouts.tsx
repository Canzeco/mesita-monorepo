import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

import {
  moneyLines,
  stateKey,
  type PartnerCommissionState,
  type PartnerList,
  type PartnerPayout,
  type PartnerPayouts,
  type PartnerPurchase,
  type PartnerPurchases,
  type PartnerStanding,
} from "../partners";

import { day, FailedLine, Panel, parts } from "./partners-parts";

// REFERRALS › THE MONEY (MESITA-6341, MESITA-7132): what the guest earned by
// where it stands, every purchase that used the code, and every payout to
// their bank account. Every amount and every sum is the server's.

/** One list read as the view receives it: unread, failed, or answered. */
export type ListRead<T> = { data: PartnerList<T> | undefined; failed: boolean };

export function PayoutsTab({
  standing,
  purchases,
  payouts,
  onReload,
}: {
  standing: PartnerStanding;
  purchases: ListRead<PartnerPurchases>;
  payouts: ListRead<PartnerPayouts>;
  onReload: () => void;
}) {
  const t = useT();
  const open = standing.payoutsOpen;
  const bought = purchases.data?.kind === "ready" ? purchases.data.data.purchases : null;
  const sent = payouts.data?.kind === "ready" ? payouts.data.data.payouts : null;
  const summary = standing.totals.map((totals) => ({ currency: totals.currency, lines: moneyLines(totals, open) })).filter((s) => s.lines.length > 0);

  return (
    <>
      {summary.length > 0 ? (
        <Panel title={t("mePartners.summaryTitle")} testID="partners-summary">
          {summary.map((s) => (
            <View key={s.currency} style={styles.block}>
              {s.lines.map((line) => (
                <View key={line.key} style={parts.between}>
                  <Text role="small" tone="muted" style={parts.grow}>{t(line.key)}</Text>
                  <Text role="numeric">{moneyLabel(line.cents, line.currency)}</Text>
                </View>
              ))}
            </View>
          ))}
        </Panel>
      ) : null}

      <Panel title={t("mePartners.purchasesTitle")} testID="partners-activity">
        {bought ? (
          bought.length > 0 ? (
            bought.map((p) => <PurchaseLine key={p.id} purchase={p} open={open} />)
          ) : (
            <Text role="small" tone="muted">{t(standing.deactivated ? "mePartners.emptyLeft" : "mePartners.activityEmpty")}</Text>
          )
        ) : purchases.failed ? (
          <FailedLine text={t("mePartners.loadFailed")} onRetry={onReload} />
        ) : (
          <Skeleton style={parts.listBone} />
        )}
      </Panel>

      {/* Nothing was ever sent while bank payouts are closed: no empty list. */}
      {open || (sent ?? []).length > 0 ? (
        <Panel title={t("mePartners.transfersTitle")} testID="partners-transfers">
          {sent ? (
            sent.length > 0 ? (
              sent.map((p) => <PayoutLine key={p.id} payout={p} />)
            ) : (
              <Text role="small" tone="muted">{t("mePartners.transfersEmpty")}</Text>
            )
          ) : payouts.failed ? (
            <FailedLine text={t("mePartners.loadFailed")} onRetry={onReload} />
          ) : (
            <Skeleton style={parts.listBone} />
          )}
        </Panel>
      ) : null}
    </>
  );
}

const STATE_TONE: Record<PartnerCommissionState, StatusTone> = {
  clearing: "amber",
  on_hold: "amber",
  needs_bank: "amber",
  ready: "green",
  problem: "amber",
  on_its_way: "green",
  paid: "green",
  void: "grey",
};

function PurchaseLine({ purchase: p, open }: { purchase: PartnerPurchase; open: boolean }) {
  const t = useT();
  const kept = p.state !== "void";
  return (
    <View style={parts.line}>
      <View style={parts.between}>
        <View style={parts.grow}>
          <Text role="label">{boughtWords(t, p)}</Text>
          <Text role="caption" tone="muted" numberOfLines={1}>
            {[p.place_name, day(p.created_at, "short")].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text role="numeric" tone={kept ? "ink" : "muted"}>{moneyLabel(p.commission_cents, p.currency)}</Text>
      </View>
      <View style={parts.between}>
        <Text role="caption" tone="muted">{t("mePartners.paid", { amount: moneyLabel(p.amount_paid_cents, p.currency) })}</Text>
        <StatusBox status={{ label: t(stateKey(p.state, open)), tone: STATE_TONE[p.state] }} />
      </View>
    </View>
  );
}

/** What was bought, in the reader's words: "Place added with Max", "Pro",
 *  "Upgrade to Max", "Renewal of Pro". */
function boughtWords(t: ReturnType<typeof useT>, p: PartnerPurchase): string {
  const plan = p.plan === "max" ? "Max" : p.plan === "pro" ? "Pro" : null;
  switch (p.bought) {
    case "place_create":
      return plan ? t("mePartners.boughtPlaceWith", { plan }) : t("mePartners.boughtPlace");
    case "upgrade":
      return t("mePartners.boughtUpgrade");
    case "renewal":
      return plan ? t("mePartners.boughtRenewalOf", { plan }) : t("mePartners.boughtRenewal");
    case "max":
      return "Max";
    case "pro":
      return "Pro";
  }
}

const PAYOUT_STATE: Record<PartnerPayout["state"], { key: string; tone: StatusTone }> = {
  on_its_way: { key: "mePartners.stateOnItsWay", tone: "green" },
  paid: { key: "mePartners.statePaid", tone: "green" },
  needs_bank: { key: "mePartners.payoutReturned", tone: "red" },
  problem: { key: "mePartners.stateProblem", tone: "amber" },
};

function PayoutLine({ payout: p }: { payout: PartnerPayout }) {
  const t = useT();
  const state = PAYOUT_STATE[p.state];
  return (
    <View style={[parts.line, parts.between]}>
      <View style={styles.payoutDay}>
        <Text role="label">{day(p.paid_at ?? p.created_at, "short")}</Text>
        <StatusBox status={{ label: t(state.key), tone: state.tone }} />
      </View>
      <Text role="numeric">{moneyLabel(p.amount_cents, p.currency)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.sm },
  payoutDay: { flex: 1, alignItems: "flex-start", gap: space.xs },
});

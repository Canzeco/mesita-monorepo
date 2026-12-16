import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

import {
  moneyLines,
  type PartnerList,
  type PartnerPayout,
  type PartnerPayouts,
  type PartnerStanding,
} from "../partners";

import { day, FailedLine, Panel, parts } from "./partners-parts";

// REFERRALS › PAYOUTS (MESITA-6341, MESITA-7132, MESITA-7142), the last step:
// what the guest earned by where it stands, and every payout to their bank
// account. While bank payouts are closed it says the money is kept, with no
// date. Every amount and every sum is the server's.

/** One list read as the view receives it: unread, failed, or answered. */
export type ListRead<T> = { data: PartnerList<T> | undefined; failed: boolean };

export function PayoutsTab({
  standing,
  payouts,
  onReload,
}: {
  standing: PartnerStanding;
  payouts: ListRead<PartnerPayouts>;
  onReload: () => void;
}) {
  const t = useT();
  const open = standing.payoutsOpen;
  const sent = payouts.data?.kind === "ready" ? payouts.data.data.payouts : null;
  const summary = standing.totals.map((totals) => ({ currency: totals.currency, lines: moneyLines(totals, open) })).filter((s) => s.lines.length > 0);

  return (
    <>
      {open ? null : <Text role="small">{t("mePartners.keptBody")}</Text>}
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
      ) : (
        <Panel title={t("mePartners.summaryTitle")} testID="partners-summary">
          <Text role="small" tone="muted">{t("mePartners.summaryEmpty")}</Text>
        </Panel>
      )}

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

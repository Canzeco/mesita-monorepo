import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import {
  commissionCounts,
  partnerDashboardLink,
  summaryRows,
  waitingTotals,
  type PartnerCommissionStatus,
  type PartnerList,
  type PartnerPayouts,
  type PartnerPurchase,
  type PartnerPurchases,
  type PartnerStanding,
  type PartnerTransfer,
} from "../partners";

import { day, Dot, FailedLine, LiveCode, Panel, parts, SoonPill, type TabMode } from "./partners-parts";

// REFERRALS › PAYOUTS (MESITA-6341): the log. The code to share again, what
// was earned per currency, every purchase that used the code, every payout to
// the guest's Stripe. Every amount is the server's; nothing here is a sample.

/** One list read as the view receives it: unread, failed, or answered. */
export type ListRead<T> = { data: PartnerList<T> | undefined; failed: boolean };

/** How a pending commission reads: Stripe not connected yet, on its way, or
 *  (for a guest who left) neither promise. */
type PendingWord = "mePartners.statusWaiting" | "mePartners.statusPending" | "mePartners.statusPendingLeft";

export function PayoutsTab({
  mode,
  standing,
  purchases,
  payouts,
  onRetry,
  onReload,
  onSetup,
  embedded = false,
}: {
  mode: TabMode;
  standing: PartnerStanding | null;
  purchases: ListRead<PartnerPurchases>;
  payouts: ListRead<PartnerPayouts>;
  onRetry: () => void;
  onReload: () => void;
  onSetup: () => void;
  /** MESITA-6740: inside the one Referrals page, under the code and the
   *  Get paid card: no second code row and no second connect prompt. */
  embedded?: boolean;
}) {
  const t = useT();
  if (mode === "error") {
    return (
      <Panel>
        <FailedLine text={t("mePartners.loadFailed")} onRetry={onRetry} />
      </Panel>
    );
  }
  if (mode === "off" || !standing) {
    return (
      <Panel title={t("mePartners.tabPayouts")} action={<SoonPill />} testID="partners-payouts-soon">
        <Text role="small" tone="muted">{t("mePartners.payoutsSoon")}</Text>
        <Dot>{t("mePartners.soonEarned")}</Dot>
        <Dot>{t("mePartners.soonPurchases")}</Dot>
        <Dot>{t("mePartners.soonPayouts")}</Dot>
      </Panel>
    );
  }

  const left = standing.deactivated;
  const live = !left && standing.code?.status === "active" ? standing.code : null;
  const codeRow = live && !embedded ? (
    <Panel title={t("mePartners.yourCode")} testID="partners-share-again">
      <LiveCode code={live} compact />
    </Panel>
  ) : null;

  // Not a referrer yet: the lists answer 403 until the first code is made.
  if (purchases.data?.kind === "not_partner") {
    return (
      <Panel testID="partners-not-yet">
        <Text role="small" tone="muted">{t("mePartners.payoutsNotYet")}</Text>
        <Button kind="secondary" pill label={t("mePartners.goSetup")} onPress={onSetup} />
      </Panel>
    );
  }

  const bought = purchases.data?.kind === "ready" ? purchases.data.data.purchases : null;
  const moved = payouts.data?.kind === "ready" ? payouts.data.data : null;
  const stripeReady = standing.stripeStatus === "ready";
  const pendingWord: PendingWord = left ? "mePartners.statusPendingLeft" : stripeReady ? "mePartners.statusPending" : "mePartners.statusWaiting";
  const waiting = bought && !stripeReady && !left ? waitingTotals(bought) : [];
  const summary = bought ? summaryRows(bought, moved ? moved.transfers : null) : [];

  return (
    <>
      {codeRow}

      {waiting.length > 0 && !embedded ? (
        <Panel testID="partners-connect-first">
          <Text role="label">
            {t("mePartners.waiting", { amount: waiting.map((w) => moneyLabel(w.cents, w.currency)).join(" · ") })}
          </Text>
          <Button label={t("mePartners.goSetup")} onPress={onSetup} />
        </Panel>
      ) : null}

      {summary.length > 0 ? (
        <Panel title={t("mePartners.summaryTitle")} testID="partners-summary">
          {summary.map((row) => (
            <View key={row.currency} style={styles.block}>
              <SumLine label={t("mePartners.earned")} cents={row.earned} currency={row.currency} strong />
              <SumLine label={t(pendingWord)} cents={row.pending} currency={row.currency} />
              <SumLine label={t("mePartners.statusTransferred")} cents={row.sent} currency={row.currency} />
              {row.takenBack > 0 ? <SumLine label={t("mePartners.sumTakenBack")} cents={row.takenBack} currency={row.currency} /> : null}
              {row.netted > 0 ? <SumLine label={t("mePartners.sumNetted")} cents={row.netted} currency={row.currency} /> : null}
            </View>
          ))}
        </Panel>
      ) : null}

      <Panel title={t("mePartners.purchasesTitle")} testID="partners-activity">
        {bought ? (
          bought.length > 0 ? (
            bought.map((p) => <PurchaseLine key={p.id} purchase={p} pendingWord={pendingWord} />)
          ) : left ? (
            <Text role="small" tone="muted">{t("mePartners.emptyLeft")}</Text>
          ) : live ? (
            <Text role="small" tone="muted">{t("mePartners.activityEmpty")}</Text>
          ) : (
            <>
              <Text role="small" tone="muted">{t("mePartners.emptyNoCode")}</Text>
              <Button kind="secondary" pill label={t("mePartners.goSetup")} onPress={onSetup} />
            </>
          )
        ) : purchases.failed ? (
          <FailedLine text={t("mePartners.loadFailed")} onRetry={onReload} />
        ) : (
          <Skeleton style={parts.listBone} />
        )}
      </Panel>

      <Panel title={t("mePartners.transfersTitle")} testID="partners-transfers">
        {moved ? (
          <>
            <Text role="small" tone="muted">{t("mePartners.bankBody")}</Text>
            {moved.transfers.length === 0 ? <Text role="small" tone="muted">{t("mePartners.transfersEmpty")}</Text> : null}
            {moved.transfers.map((tr) => (
              <TransferLine key={tr.id} transfer={tr} />
            ))}
            {moved.dashboard ? <DashboardButton /> : null}
          </>
        ) : payouts.failed ? (
          <FailedLine text={t("mePartners.loadFailed")} onRetry={onReload} />
        ) : payouts.data?.kind === "not_partner" ? (
          <Text role="small" tone="muted">{t("mePartners.transfersEmpty")}</Text>
        ) : (
          <Skeleton style={parts.listBone} />
        )}
      </Panel>
    </>
  );
}

/** One line of the summary; a null amount (the payouts list unread) is a dash. */
function SumLine({ label, cents, currency, strong = false }: { label: string; cents: number | null; currency: string; strong?: boolean }) {
  return (
    <View style={parts.between}>
      <Text role={strong ? "label" : "small"} tone={strong ? "ink" : "muted"} style={parts.grow}>{label}</Text>
      <Text role="numeric">{cents === null ? "–" : moneyLabel(cents, currency)}</Text>
    </View>
  );
}

const COMMISSION_KEY: Record<Exclude<PartnerCommissionStatus, "pending">, string> = {
  transferred: "mePartners.statusTransferred",
  reversed: "mePartners.statusReversed",
  owed_back: "mePartners.statusOwedBack",
  void: "mePartners.statusVoid",
};
const COMMISSION_TONE: Record<PartnerCommissionStatus, StatusTone> = {
  pending: "amber",
  transferred: "green",
  reversed: "red",
  owed_back: "red",
  void: "grey",
};

function PurchaseLine({ purchase: p, pendingWord }: { purchase: PartnerPurchase; pendingWord: PendingWord }) {
  const t = useT();
  const kept = commissionCounts(p.status);
  return (
    <View style={parts.line}>
      <View style={parts.between}>
        <View style={parts.grow}>
          <Text role="label">{boughtWords(t, p)}</Text>
          <Text role="caption" tone="muted" numberOfLines={1}>
            {[p.place_name, day(p.created_at, "short")].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text role="numeric" tone={kept ? "ink" : "muted"} style={kept ? null : styles.struck}>
          {moneyLabel(p.commission_cents, p.currency)}
        </Text>
      </View>
      <View style={parts.between}>
        <Text role="caption" tone="muted">{t("mePartners.paid", { amount: moneyLabel(p.amount_paid_cents, p.currency) })}</Text>
        <StatusBox status={{ label: t(p.status === "pending" ? pendingWord : COMMISSION_KEY[p.status]), tone: COMMISSION_TONE[p.status] }} />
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

function TransferLine({ transfer: tr }: { transfer: PartnerTransfer }) {
  const t = useT();
  const kept = commissionCounts(tr.status);
  return (
    <View style={[parts.line, parts.between]}>
      <View style={styles.transferDay}>
        <Text role="label">{day(tr.transferred_at ?? tr.created_at, "short")}</Text>
        {kept || tr.status === "pending" ? null : (
          <StatusBox status={{ label: t(COMMISSION_KEY[tr.status]), tone: COMMISSION_TONE[tr.status] }} />
        )}
      </View>
      <Text role="numeric" tone={kept ? "ink" : "muted"} style={kept ? null : styles.struck}>
        {moneyLabel(tr.amount_cents, tr.currency)}
      </Text>
    </View>
  );
}

/** Into Stripe's own dashboard, where the bank payouts live: a fresh
 *  single-use link per tap, opened in the browser sheet. */
function DashboardButton() {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = async () => {
    if (pending) return;
    setPending(true);
    setFailed(false);
    const url = await partnerDashboardLink();
    const opened = url ? await WebBrowser.openBrowserAsync(url).then(() => true, () => false) : false;
    setFailed(!opened);
    setPending(false);
  };

  return (
    <>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t("mePartners.openStripe")}
        accessibilityState={{ busy: pending }}
        disabled={pending}
        testID="partners-dashboard"
        onPress={() => void open()}
        style={({ pressed }) => [styles.outbound, pressed && pressedStyle]}
      >
        {pending ? <Spinner /> : <Icon name="external-link" size={16} strokeWidth={2.25} />}
        <Text role="label">{t("mePartners.openStripe")}</Text>
      </Pressable>
      {failed ? <Text role="small" tone="danger" accessibilityRole="alert">{t("mePartners.openStripeFailed")}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.sm },
  struck: { textDecorationLine: "line-through" },
  transferDay: { flex: 1, alignItems: "flex-start", gap: space.xs },
  outbound: { minHeight: 44, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
});

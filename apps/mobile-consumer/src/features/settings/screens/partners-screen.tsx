import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";
import { colors, pressedStyle, radius, space } from "@/theme";

import {
  commissionCounts,
  commissionTotals,
  createPartnerCode,
  displayPartnerCode,
  listPartnerPayouts,
  listPartnerPurchases,
  PARTNER_PAYOUTS_KEY,
  PARTNER_PURCHASES_KEY,
  PARTNER_STANDING_KEY,
  partnerDashboardLink,
  startPartnerOnboarding,
  usePartnerStanding,
  waitingTotals,
  type PartnerCode,
  type PartnerCommissionStatus,
  type PartnerPurchase,
  type PartnerStanding,
  type PartnerStripeStatus,
  type PartnerTransfer,
} from "../partners";

// ME › PARTNERS, the web's PartnersPage (MESITA-6280), native since
// MESITA-6289: nothing leaves for partners.mesita.ai. The panels follow the
// guest:
//
//   no code yet          has a code (or left)      program off
//   Deal                 Your code                 Deal · Opening soon
//   How it works         Payouts (Stripe)          How it works
//   Your code [Generate] Activity
//   Payouts              Deal
//   Activity             How it works
//
// The deal and the steps draw at once; until consumer-partner-get answers,
// nothing offers Generate. While genesis_partners is off (or turns off
// mid-session, a 404 not_available on a tap) only Deal and How it works show.

/** Where this screen lives in the app; Stripe's hosted setup returns here. */
const HERE = "/me/partners";

/** The worked example's plan: Max, a year, US$999. A code takes 10% off,
 *  rounded half up like the server; the partner earns 30% of what is paid. */
const EXAMPLE_LIST_CENTS = 99_900;
const EXAMPLE_PAYS_CENTS = Math.round(EXAMPLE_LIST_CENTS * 0.9);
const EXAMPLE_EARN_CENTS = Math.round(EXAMPLE_PAYS_CENTS * 0.3);

const STEPS = ["stepCode", "stepShare", "stepStripe"] as const;

type Status = "loading" | "off" | "error";

function day(iso: string | null | undefined, month: "short" | "long"): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return iso ?? "";
  return at.toLocaleDateString(guestTag(), { day: "numeric", month, year: "numeric" });
}

export function PartnersScreen() {
  const query = usePartnerStanding(true);
  // The program switched off mid-session (a 404 not_available on a tap).
  const [off, setOff] = useState(false);
  const answer = query.data;

  let body: ReactNode;
  if (off || (answer && !answer.on)) body = <Explainer status="off" />;
  else if (answer?.on) body = <PartnersOn standing={answer.standing} onOff={() => setOff(true)} />;
  else body = <Explainer status={query.isError ? "error" : "loading"} onRetry={() => void query.refetch()} />;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {body}
    </ScrollView>
  );
}

/** Not on (loading, off, failed): the program explained, nothing to tap but
 *  Try again. */
function Explainer({ status, onRetry }: { status: Status; onRetry?: () => void }) {
  return (
    <>
      <DealPanel status={status} onRetry={onRetry} />
      <HowPanel />
    </>
  );
}

function PartnersOn({ standing, onOff }: { standing: PartnerStanding; onOff: () => void }) {
  const client = useQueryClient();
  const purchases = useQuery({ queryKey: PARTNER_PURCHASES_KEY, queryFn: ({ signal }) => listPartnerPurchases(signal) });
  const payouts = useQuery({ queryKey: PARTNER_PAYOUTS_KEY, queryFn: ({ signal }) => listPartnerPayouts(signal) });

  /** A code was made, the guest left, or Stripe's setup closed: read again. */
  const reload = () => {
    void client.invalidateQueries({ queryKey: PARTNER_STANDING_KEY });
    void client.invalidateQueries({ queryKey: PARTNER_PURCHASES_KEY });
    void client.invalidateQueries({ queryKey: PARTNER_PAYOUTS_KEY });
  };

  if (purchases.data?.kind === "off" || payouts.data?.kind === "off") return <Explainer status="off" />;

  const bought = purchases.data?.kind === "ready" ? purchases.data.data.purchases : null;
  const panels = {
    code: <CodePanel key="code" standing={standing} onChanged={reload} onOff={onOff} />,
    stripe: standing.deactivated ? null : (
      <StripePanel key="stripe" status={standing.stripeStatus} purchases={bought} onReturn={reload} onOff={onOff} />
    ),
    activity: (
      <ActivityPanel
        key="activity"
        purchases={purchases.data ?? null}
        payouts={payouts.data ?? null}
        failed={purchases.isError}
        onRetry={() => {
          void purchases.refetch();
          void payouts.refetch();
        }}
      />
    ),
    deal: <DealPanel key="deal" status={null} />,
    how: <HowPanel key="how" />,
  };
  const hasCode = standing.code?.status === "active" || standing.deactivated;
  const order = hasCode
    ? (["code", "stripe", "activity", "deal", "how"] as const)
    : (["deal", "how", "code", "stripe", "activity"] as const);
  return <>{order.map((id) => panels[id])}</>;
}

/** A white box with its heading, the web's Panel. */
function Panel({ title, action, testID, children }: { title?: string; action?: ReactNode; testID?: string; children: ReactNode }) {
  return (
    <View style={styles.card} testID={testID}>
      {title ? (
        <View style={styles.head}>
          <Text role="strong" style={styles.grow}>{title}</Text>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** The deal said once: the headline, 10% | 30%, and one worked example at
 *  Max's list price. `status` is the standing while the program is not on. */
function DealPanel({ status, onRetry }: { status: Status | null; onRetry?: () => void }) {
  const t = useT();
  return (
    <Panel testID="partners-deal">
      {status === "loading" ? <Skeleton style={styles.statusBone} /> : null}
      {status === "error" ? (
        <View style={styles.between}>
          <Text role="small" tone="muted" style={styles.grow}>{t("mePartners.checkFailed")}</Text>
          <Button kind="secondary" pill label={t("mePartners.retry")} onPress={onRetry ?? (() => undefined)} />
        </View>
      ) : null}
      {status === "off" ? (
        <View style={styles.soon} testID="partners-soon">
          <Text role="status">{t("mePartners.opening")}</Text>
        </View>
      ) : null}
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
  );
}

/** The three steps, in the order a guest takes them. */
function HowPanel() {
  const t = useT();
  return (
    <Panel title={t("mePartners.howTitle")}>
      {STEPS.map((step, i) => (
        <View key={step} style={styles.step}>
          <View style={styles.stepMark}>
            <Text role="caption" tone="onInk">{i + 1}</Text>
          </View>
          <Text role="small" style={styles.stepText}>{t(`mePartners.${step}`)}</Text>
        </View>
      ))}
      <Text role="caption" tone="muted">{t("mePartners.fineprint")}</Text>
    </Panel>
  );
}

/** Your code: one Generate button, then the code with Copy, Share and how
 *  long it works. An ended code says so and offers Generate again; a guest
 *  who left reads that they left, with no button. */
function CodePanel({ standing, onChanged, onOff }: { standing: PartnerStanding; onChanged: () => void; onOff: () => void }) {
  const t = useT();
  const [made, setMade] = useState<PartnerCode | null>(null);
  const [left, setLeft] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = made ?? standing.code;
  const live = code?.status === "active" ? code : null;

  if (left || standing.deactivated) {
    return (
      <Panel title={t("mePartners.leftTitle")} testID="partners-left">
        <Text role="small" tone="muted">{t("mePartners.leftBody")}</Text>
      </Panel>
    );
  }

  const generate = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const end = await createPartnerCode();
    setPending(false);
    if (end.kind === "off") return onOff();
    if (end.kind === "refused") return setError(t(end.key));
    if (end.kind === "made") setMade(end.code);
    else setLeft(true);
    onChanged();
  };

  return (
    <Panel title={t("mePartners.yourCode")} testID="partners-your-code">
      {live ? (
        <LiveCode code={live} />
      ) : (
        <>
          <Text role="small" tone="muted">{t("mePartners.codeBody")}</Text>
          {code ? (
            <Text role="small">
              {t(code.status === "deactivated" ? "mePartners.turnedOff" : "mePartners.expired", {
                code: code.code,
                date: day(code.ended_at ?? code.expires_at, "long"),
              })}
            </Text>
          ) : null}
          <Button
            testID="partners-generate"
            label={code ? t("mePartners.generateAgain") : t("mePartners.generate")}
            busy={pending}
            onPress={() => void generate()}
          />
          {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
        </>
      )}
    </Panel>
  );
}

/** The live code, large, with Copy, Share and how long it works. */
function LiveCode({ code }: { code: PartnerCode }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  // Read once when the code shows: the page is not left open across an expiry.
  const [shownAt] = useState(() => Date.now());
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const copy = () =>
    void Clipboard.setStringAsync(code.code).then(
      () => setCopied(true),
      () => undefined,
    );
  // A closed share sheet is the guest's choice: silent.
  const share = () => void Share.share({ message: t("mePartners.shareText", { code: code.code }) }).catch(() => undefined);
  // In its renewal grace a code still works, but its old end is past: no date.
  const showExpiry = Date.parse(code.expires_at) > shownAt;

  return (
    <>
      <Text role="title" selectable style={styles.code} testID="partners-code">{displayPartnerCode(code.code)}</Text>
      {showExpiry ? (
        <Text role="small" tone="muted">{t("mePartners.validUntil", { date: day(code.expires_at, "long") })}</Text>
      ) : null}
      <View style={styles.pair}>
        <View style={styles.grow}>
          <Button kind="secondary" pill icon={copied ? "check" : "copy"} label={copied ? t("mePartners.copied") : t("mePartners.copy")} onPress={copy} />
        </View>
        <View style={styles.grow}>
          <Button kind="secondary" pill icon="share-2" label={t("mePartners.share")} onPress={share} />
        </View>
      </View>
    </>
  );
}

const STRIPE_KEY: Record<PartnerStripeStatus, string> = {
  none: "mePartners.stripeNone",
  onboarding: "mePartners.stripeOnboarding",
  ready: "mePartners.stripeReady",
};
const STRIPE_TONE: Record<PartnerStripeStatus, StatusTone> = { none: "grey", onboarding: "amber", ready: "green" };

/** Payouts: where the partner's Stripe account stands and one button into
 *  Stripe's hosted setup. It is an https page, so it opens in the browser
 *  sheet and comes back through the bounce page (@/lib/web-return); the
 *  standing is read again when the sheet closes, however it closed. While
 *  commissions wait and Stripe is not ready, one line says how much waits. */
function StripePanel({
  status,
  purchases,
  onReturn,
  onOff,
}: {
  status: PartnerStripeStatus;
  /** The purchases once read, for the waiting line; null until then. */
  purchases: PartnerPurchase[] | null;
  onReturn: () => void;
  onOff: () => void;
}) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const end = await startPartnerOnboarding(webReturnUrl(HERE));
    if (end.kind === "url") {
      await WebBrowser.openAuthSessionAsync(end.url, Linking.createURL(HERE)).catch(() => undefined);
      onReturn();
    } else if (end.kind === "off") onOff();
    else setError(t(end.key));
    setPending(false);
  };

  const waiting = status === "ready" || !purchases ? [] : waitingTotals(purchases);

  return (
    <Panel
      title={t("mePartners.payoutsTitle")}
      action={<StatusBox status={{ label: t(STRIPE_KEY[status]), tone: STRIPE_TONE[status] }} />}
      testID="partners-stripe"
    >
      <Text role="small" tone="muted">{status === "ready" ? t("mePartners.stripeReadyBody") : t("mePartners.stripeBody")}</Text>
      {waiting.length > 0 ? (
        <Text role="label" testID="partners-waiting">
          {t("mePartners.waiting", { amount: waiting.map((w) => moneyLabel(w.cents, w.currency)).join(" · ") })}
        </Text>
      ) : null}
      {status !== "ready" ? (
        <Button
          testID="partners-connect"
          label={status === "none" ? t("mePartners.connect") : t("mePartners.continueStripe")}
          busy={pending}
          onPress={() => void start()}
        />
      ) : null}
      {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </Panel>
  );
}

const COMMISSION_KEY: Record<PartnerCommissionStatus, string> = {
  pending: "mePartners.statusPending",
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

type ListAnswer<T> = { kind: "off" } | { kind: "not_partner" } | { kind: "ready"; data: T } | null;

/** Activity: the commissions kept per currency, then every purchase that
 *  used the code; beneath, the transfers to Stripe and the way into Stripe's
 *  own dashboard. Hidden entirely while the guest is not a partner. */
function ActivityPanel({
  purchases,
  payouts,
  failed,
  onRetry,
}: {
  purchases: ListAnswer<{ testMode: boolean; purchases: PartnerPurchase[] }>;
  payouts: ListAnswer<{ testMode: boolean; transfers: PartnerTransfer[]; dashboard: boolean }>;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  if (purchases?.kind === "not_partner" || purchases?.kind === "off") return null;
  const testMode = (purchases?.kind === "ready" && purchases.data.testMode) || (payouts?.kind === "ready" && payouts.data.testMode);
  return (
    <>
      {testMode ? (
        <View style={styles.test}>
          <Text role="status" tone="testBannerInk">{t("mePartners.testMode")}</Text>
        </View>
      ) : null}
      <Panel title={t("mePartners.activityTitle")} testID="partners-activity">
        {purchases?.kind === "ready" ? (
          <PurchasesBody purchases={purchases.data.purchases} />
        ) : failed ? (
          <View style={styles.between}>
            <Text role="small" tone="muted" style={styles.grow}>{t("mePartners.loadFailed")}</Text>
            <Button kind="secondary" pill label={t("mePartners.retry")} onPress={onRetry} />
          </View>
        ) : (
          <Skeleton style={styles.listBone} />
        )}
      </Panel>
      {payouts?.kind === "ready" && (payouts.data.dashboard || payouts.data.transfers.length > 0) ? (
        <TransfersPanel transfers={payouts.data.transfers} hasDashboard={payouts.data.dashboard} />
      ) : null}
    </>
  );
}

function PurchasesBody({ purchases }: { purchases: PartnerPurchase[] }) {
  const t = useT();
  if (purchases.length === 0) return <Text role="small" tone="muted">{t("mePartners.activityEmpty")}</Text>;
  return (
    <>
      <View>
        <Text role="caption" tone="muted">{t("mePartners.earned")}</Text>
        {commissionTotals(purchases).map((total) => (
          <Text key={total.currency} role="title">{moneyLabel(total.cents, total.currency)}</Text>
        ))}
      </View>
      {purchases.map((p) => {
        const kept = commissionCounts(p.status);
        return (
          <View key={p.id} style={styles.line}>
            <View style={styles.between}>
              <View style={styles.grow}>
                <Text role="label">{boughtWords(t, p)}</Text>
                <Text role="caption" tone="muted" numberOfLines={1}>
                  {[p.place_name, day(p.created_at, "short")].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Text role="numeric" tone={kept ? "ink" : "muted"} style={kept ? null : styles.struck}>
                {moneyLabel(p.commission_cents, p.currency)}
              </Text>
            </View>
            <View style={styles.between}>
              <Text role="caption" tone="muted">{t("mePartners.paid", { amount: moneyLabel(p.amount_paid_cents, p.currency) })}</Text>
              <StatusBox status={{ label: t(COMMISSION_KEY[p.status]), tone: COMMISSION_TONE[p.status] }} />
            </View>
          </View>
        );
      })}
    </>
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

function TransfersPanel({ transfers, hasDashboard }: { transfers: PartnerTransfer[]; hasDashboard: boolean }) {
  const t = useT();
  return (
    <Panel title={t("mePartners.transfersTitle")} testID="partners-transfers">
      <Text role="small" tone="muted">{t("mePartners.bankBody")}</Text>
      {hasDashboard ? <DashboardButton /> : null}
      {transfers.map((tr) => {
        const kept = commissionCounts(tr.status);
        return (
          <View key={tr.id} style={[styles.line, styles.between]}>
            <View style={styles.transferDay}>
              <Text role="label">{day(tr.transferred_at ?? tr.created_at, "short")}</Text>
              {kept ? null : <StatusBox status={{ label: t(COMMISSION_KEY[tr.status]), tone: COMMISSION_TONE[tr.status] }} />}
            </View>
            <Text role="numeric" tone={kept ? "ink" : "muted"} style={kept ? null : styles.struck}>
              {moneyLabel(tr.amount_cents, tr.currency)}
            </Text>
          </View>
        );
      })}
    </Panel>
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
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xl },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  pair: { flexDirection: "row", gap: space.sm },
  statusBone: { width: 112, height: 24, borderRadius: radius.full },
  listBone: { height: 48 },
  soon: { alignSelf: "flex-start", backgroundColor: colors.fill, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: space.xs },
  numbers: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  number: { flex: 1, paddingVertical: space.md, gap: space.xs },
  numberRight: { borderLeftWidth: 1, borderColor: colors.border, paddingLeft: space.lg },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  stepMark: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  stepText: { flex: 1, paddingTop: 2 },
  code: { letterSpacing: 1 },
  test: { backgroundColor: colors.testBanner, borderRadius: radius.xl, paddingHorizontal: space.md, paddingVertical: space.sm },
  line: { borderTopWidth: 1, borderColor: colors.border, paddingTop: space.md, gap: space.xs },
  struck: { textDecorationLine: "line-through" },
  transferDay: { flex: 1, alignItems: "flex-start", gap: space.xs },
  outbound: { minHeight: 44, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
});

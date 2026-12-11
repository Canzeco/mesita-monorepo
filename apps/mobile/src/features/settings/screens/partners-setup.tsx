import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";
import { colors, radius, space, text, weight } from "@/theme";

import {
  createPartnerCode,
  PARTNER_STANDING_KEY,
  startPartnerOnboarding,
  summaryRows,
  waitingTotals,
  type PartnerAnswer,
  type PartnerCode,
  type PartnerPurchase,
  type PartnerStanding,
  type PartnerStripeStatus,
} from "../partners";

import { day, FailedLine, HERE, LiveCode, Panel, SoonPill, type TabMode } from "./partners-parts";

// REFERRALS › YOUR CODE (MESITA-6341; cleaner in MESITA-6737, from the two
// boards Pato approved). Before a code: ① a black box with Get your code, ②
// Get paid with Stripe, its three asks as tiles, then one footnote. With a
// live code: the code huge on the black box with Copy and Share, one line on
// the deal, Stripe as one row once ready, and Places with your code and
// Earned from the purchases. Either step can be done first. Program off: both
// cards say what they will hold, with no button. A guest who left reads that
// they left. No pink.

export function SetupTab({
  mode,
  standing,
  purchases,
  onRetry,
  onReload,
  onOff,
  onPayouts,
}: {
  mode: TabMode;
  standing: PartnerStanding | null;
  /** The purchases once read, for the waiting line; null until then. */
  purchases: PartnerPurchase[] | null;
  onRetry: () => void;
  onReload: () => void;
  onOff: () => void;
  onPayouts: () => void;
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
      <>
        <Panel title={t("mePartners.yourCode")} step={1} action={<SoonPill />} testID="partners-your-code">
          <Text role="small" tone="muted">{t("mePartners.codeSoon")}</Text>
        </Panel>
        <Panel title={t("mePartners.stripeTitle")} step={2} action={<SoonPill />} testID="partners-stripe">
          <StripeAsks />
        </Panel>
      </>
    );
  }
  if (standing.deactivated) {
    return (
      <Panel title={t("mePartners.leftTitle")} testID="partners-left">
        <Text role="small" tone="muted">{t("mePartners.leftBody")}</Text>
      </Panel>
    );
  }
  const live = standing.code?.status === "active";
  return (
    <>
      <CodeCard code={standing.code} onChanged={onReload} onOff={onOff} />
      {live ? <Text role="small" tone="muted" style={styles.center}>{t("mePartners.liveLine")}</Text> : null}
      <StripeCard status={standing.stripeStatus} purchases={purchases} onReturn={onReload} onOff={onOff} onPayouts={onPayouts} />
      {live && purchases ? <Glance purchases={purchases} /> : null}
      {standing.stripeStatus !== "ready" ? <Text role="caption" tone="muted" style={styles.center}>{t("mePartners.stripeFoot")}</Text> : null}
    </>
  );
}

/** Places with your code and Earned, at a glance (MESITA-6737); the list
 *  stays in Payouts. Earned is what the guest keeps, per currency. */
function Glance({ purchases }: { purchases: PartnerPurchase[] }) {
  const t = useT();
  const earned = summaryRows(purchases, null).filter((r) => r.earned > 0);
  return (
    <View style={styles.glance} testID="partners-glance">
      <View style={styles.tile}>
        <Text role="small" tone="muted">{t("mePartners.statPlaces")}</Text>
        <Text style={styles.figure}>{String(purchases.length)}</Text>
      </View>
      <View style={styles.tile}>
        <Text role="small" tone="muted">{t("mePartners.statEarned")}</Text>
        <Text style={styles.figure} adjustsFontSizeToFit numberOfLines={1}>
          {earned.length ? earned.map((r) => moneyLabel(r.earned, r.currency)).join(" · ") : moneyLabel(0, "usd")}
        </Text>
      </View>
    </View>
  );
}

const CODE_STATUS: Record<PartnerCode["status"], string> = {
  active: "mePartners.codeActive",
  expired: "mePartners.codeExpired",
  deactivated: "mePartners.codeOff",
};

/** ① Your code: one Generate button, then the code with Copy, Share and how
 *  long it works. An ended code says so and offers Generate again. */
function CodeCard({ code, onChanged, onOff }: { code: PartnerCode | null; onChanged: () => void; onOff: () => void }) {
  const t = useT();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = code?.status === "active" ? code : null;

  const generate = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const end = await createPartnerCode();
    setPending(false);
    if (end.kind === "off") return onOff();
    if (end.kind === "refused") return setError(t(end.key));
    // Every tab follows at once: the answer goes into the standing's cache
    // before the re-read.
    client.setQueryData<PartnerAnswer>(PARTNER_STANDING_KEY, (old) =>
      old?.on
        ? {
            on: true,
            standing:
              end.kind === "made"
                ? { ...old.standing, partner: true, code: end.code }
                : { ...old.standing, deactivated: true },
          }
        : old,
    );
    onChanged();
  };

  const status = code ? CODE_STATUS[code.status] : "mePartners.codeToDo";

  // The black box: with a live code the code is its own heading (LiveCode).
  return (
    <Panel
      ink
      title={live ? undefined : t("mePartners.yourCode")}
      step={1}
      action={<Text role="label" tone="onInkSoft">{t(status)}</Text>}
      testID="partners-your-code"
    >
      {live ? (
        <LiveCode code={live} />
      ) : (
        <>
          <Text role="body" tone="onInkSoft">{t("mePartners.codeBody")}</Text>
          {code ? (
            <Text role="small" tone="onInk">
              {t(code.status === "deactivated" ? "mePartners.turnedOff" : "mePartners.expired", {
                code: code.code,
                date: day(code.ended_at ?? code.expires_at, "long"),
              })}
            </Text>
          ) : null}
          <Button
            kind="secondary"
            testID="partners-generate"
            label={code ? t("mePartners.generateAgain") : t("mePartners.generate")}
            busy={pending}
            onPress={() => void generate()}
          />
          {error ? <Text role="small" tone="onInk" accessibilityRole="alert">{error}</Text> : null}
        </>
      )}
    </Panel>
  );
}

const STRIPE_STATUS: Record<PartnerStripeStatus, string> = {
  none: "mePartners.stripeNone",
  onboarding: "mePartners.stripeOnboarding",
  ready: "mePartners.stripeReady",
};

const ASKS: { key: string; icon: IconName }[] = [
  { key: "mePartners.stripeAskName", icon: "user" },
  { key: "mePartners.stripeAskSite", icon: "globe" },
  { key: "mePartners.stripeAskBank", icon: "landmark" },
];

/** What Stripe asks for, said before the guest leaves for Stripe's page:
 *  three tiles (MESITA-6737); the rest is the footnote under the cards. */
function StripeAsks() {
  const t = useT();
  return (
    <>
      <Text role="body" tone="muted">{t("mePartners.stripeBody")}</Text>
      <View style={styles.asks}>
        {ASKS.map((a) => (
          <View key={a.key} style={styles.ask}>
            <Icon name={a.icon} size={20} strokeWidth={2} color={colors.ink} />
            <Text role="label">{t(a.key)}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

/** ② Stripe account: where it stands and one button into Stripe's hosted
 *  setup. It is an https page, so it opens in the browser sheet and comes back
 *  through the bounce page (@/lib/web-return); the standing is read again
 *  when the sheet closes, however it closed, and the guest stays here. */
function StripeCard({
  status,
  purchases,
  onReturn,
  onOff,
  onPayouts,
}: {
  status: PartnerStripeStatus;
  purchases: PartnerPurchase[] | null;
  onReturn: () => void;
  onOff: () => void;
  onPayouts: () => void;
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

  // Ready, Stripe is one row (MESITA-6737).
  if (status === "ready") {
    return (
      <View style={styles.readyRow} testID="partners-stripe">
        <View style={styles.readyMark}>
          <Icon name="check" size={18} strokeWidth={2.5} color={colors.onInk} />
        </View>
        <View style={styles.grow}>
          <Text role="strong">{t("mePartners.stripeReadyTitle")}</Text>
          <Text role="small" tone="muted">{t("mePartners.stripeReadyBody")}</Text>
        </View>
        <Button kind="secondary" pill testID="partners-see-payouts" label={t("mePartners.tabPayouts")} onPress={onPayouts} />
      </View>
    );
  }

  return (
    <Panel
      title={t("mePartners.stripeTitle")}
      step={2}
      action={<Text role="label" tone="muted">{t(STRIPE_STATUS[status])}</Text>}
      testID="partners-stripe"
    >
      <StripeAsks />
      {waiting.length > 0 ? (
        <Text role="label" testID="partners-waiting">
          {t("mePartners.waiting", { amount: waiting.map((w) => moneyLabel(w.cents, w.currency)).join(" · ") })}
        </Text>
      ) : null}
      <Button
        testID="partners-connect"
        label={status === "none" ? t("mePartners.connect") : t("mePartners.continueStripe")}
        busy={pending}
        onPress={() => void start()}
      />
      {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center", paddingHorizontal: space.md },
  grow: { flex: 1 },
  asks: { flexDirection: "row", gap: space.sm },
  ask: { flex: 1, gap: space.sm, padding: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  readyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  readyMark: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  glance: { flexDirection: "row", gap: space.sm },
  tile: { flex: 1, gap: space.xs, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.fill },
  figure: { ...text["3xl"], fontWeight: weight.bold, color: colors.ink },
});

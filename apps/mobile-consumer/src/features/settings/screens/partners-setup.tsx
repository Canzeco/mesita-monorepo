import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";

import { Button } from "@/components/button";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";

import {
  createPartnerCode,
  PARTNER_STANDING_KEY,
  startPartnerOnboarding,
  waitingTotals,
  type PartnerAnswer,
  type PartnerCode,
  type PartnerPurchase,
  type PartnerStanding,
  type PartnerStripeStatus,
} from "../partners";

import { day, Dot, FailedLine, HERE, LiveCode, Panel, SoonPill, type TabMode } from "./partners-parts";

// REFERRALS › SETUP (MESITA-6341): two numbered cards, each with its status.
// ① Your code: To do, Active, Expired, Turned off. ② Stripe account: Not
// started, Setting up, Ready. Either can be done first. Program off: both
// cards say what they will hold, with no button. A guest who left reads that
// they left.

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
  return (
    <>
      <CodeCard code={standing.code} onChanged={onReload} onOff={onOff} />
      <StripeCard status={standing.stripeStatus} purchases={purchases} onReturn={onReload} onOff={onOff} onPayouts={onPayouts} />
    </>
  );
}

const CODE_STATUS: Record<PartnerCode["status"], { key: string; tone: StatusTone }> = {
  active: { key: "mePartners.codeActive", tone: "green" },
  expired: { key: "mePartners.codeExpired", tone: "grey" },
  deactivated: { key: "mePartners.codeOff", tone: "red" },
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

  const status = code ? CODE_STATUS[code.status] : { key: "mePartners.codeToDo", tone: "grey" as const };

  return (
    <Panel
      title={t("mePartners.yourCode")}
      step={1}
      action={<StatusBox status={{ label: t(status.key), tone: status.tone }} />}
      testID="partners-your-code"
    >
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

const STRIPE_STATUS: Record<PartnerStripeStatus, { key: string; tone: StatusTone }> = {
  none: { key: "mePartners.stripeNone", tone: "grey" },
  onboarding: { key: "mePartners.stripeOnboarding", tone: "amber" },
  ready: { key: "mePartners.stripeReady", tone: "green" },
};

/** What Stripe asks for, said before the guest leaves for Stripe's page. */
function StripeAsks() {
  const t = useT();
  return (
    <>
      <Text role="small" tone="muted">{t("mePartners.stripeBody")}</Text>
      <Dot>{t("mePartners.stripeAskName")}</Dot>
      <Dot>{t("mePartners.stripeAskSite")}</Dot>
      <Dot>{t("mePartners.stripeAskBank")}</Dot>
      <Text role="small" tone="muted">{t("mePartners.stripeLater")}</Text>
      <Text role="small" tone="muted">{t("mePartners.stripeNoStore")}</Text>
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
  const state = STRIPE_STATUS[status];

  return (
    <Panel
      title={t("mePartners.stripeTitle")}
      step={2}
      action={<StatusBox status={{ label: t(state.key), tone: state.tone }} />}
      testID="partners-stripe"
    >
      {status === "ready" ? (
        <>
          <Text role="small" tone="muted">{t("mePartners.stripeReadyBody")}</Text>
          <Button kind="secondary" pill testID="partners-see-payouts" label={t("mePartners.seePayouts")} onPress={onPayouts} />
        </>
      ) : (
        <>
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
        </>
      )}
      {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </Panel>
  );
}

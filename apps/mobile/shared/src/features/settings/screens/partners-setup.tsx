import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";

import {
  checkCodeFree,
  CODE_MAX,
  codeShapeOk,
  createPartnerCode,
  typedCode,
  type CodeFree,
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
      <CodeCard code={standing.code} onChanged={onReload} onOff={onOff} step={1} />
      <StripeCard status={standing.stripeStatus} purchases={purchases} onReturn={onReload} onOff={onOff} onPayouts={onPayouts} step={2} />
    </>
  );
}

const CODE_STATUS: Record<PartnerCode["status"], { key: string; tone: StatusTone }> = {
  active: { key: "mePartners.codeActive", tone: "green" },
  expired: { key: "mePartners.codeExpired", tone: "grey" },
  deactivated: { key: "mePartners.codeOff", tone: "red" },
};

/** Your code: the code with Copy, Share and how long it works. With no live
 *  code the guest types their own (MESITA-6740, Pato 2026-12-11: "3-6
 *  letters, unique, no spaces, only letters"): the field keeps letters only,
 *  in capitals, and says whether the code is free while they type; Create
 *  makes it. An ended code says so above the field. */
export function CodeCard({ code, onChanged, onOff, step }: { code: PartnerCode | null; onChanged: () => void; onOff: () => void; step?: number }) {
  const t = useT();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [free, setFree] = useState<{ code: string; answer: CodeFree } | null>(null);
  const live = code?.status === "active" ? code : null;
  const shapeOk = codeShapeOk(typed);
  const offRef = useRef(onOff);
  useEffect(() => {
    offRef.current = onOff;
  }, [onOff]);

  // The free check, 350 ms after the last letter; an older answer is dropped.
  useEffect(() => {
    if (live || !shapeOk) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      void checkCodeFree(typed, ctl.signal).then((answer) => {
        if (ctl.signal.aborted) return;
        if (answer === "off") return offRef.current();
        setFree({ code: typed, answer });
      });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [typed, shapeOk, live]);

  const create = async () => {
    if (pending || !shapeOk) return;
    setPending(true);
    setError(null);
    const end = await createPartnerCode(typed);
    setPending(false);
    if (end.kind === "off") return onOff();
    if (end.kind === "refused") return setError(t(end.key));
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
  const answer = free?.code === typed ? free.answer : null;
  const hint =
    typed.length === 0
      ? null
      : !shapeOk
        ? { text: t("mePartners.codeBad"), tone: "muted" as const }
        : answer === "free"
          ? { text: t("mePartners.codeFree", { code: typed }), tone: "ink" as const }
          : answer === "taken"
            ? { text: t("mePartners.codeTaken"), tone: "danger" as const }
            : null;

  return (
    <Panel
      title={t("mePartners.yourCode")}
      step={step}
      action={<StatusBox status={{ label: t(status.key), tone: status.tone }} />}
      testID="partners-your-code"
    >
      {live ? (
        <LiveCode code={live} />
      ) : (
        <>
          {code ? (
            <Text role="small">
              {t(code.status === "deactivated" ? "mePartners.turnedOff" : "mePartners.expired", {
                code: code.code,
                date: day(code.ended_at ?? code.expires_at, "long"),
              })}
            </Text>
          ) : null}
          <Field
            testID="partners-code-field"
            label={t("mePartners.chooseCode")}
            value={typed}
            onChangeText={(v) => {
              setTyped(typedCode(v));
              setError(null);
            }}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            maxLength={CODE_MAX}
            placeholder="PATO"
            returnKeyType="done"
            onSubmitEditing={() => void create()}
          />
          {hint ? <Text role="small" tone={hint.tone}>{hint.text}</Text> : null}
          <Button
            testID="partners-generate"
            label={t("mePartners.createCode")}
            busy={pending}
            disabled={!shapeOk || answer === "taken"}
            onPress={() => void create()}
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

/** Get paid: where Stripe stands and one button into Stripe's hosted
 *  setup. It is an https page, so it opens in the browser sheet and comes back
 *  through the bounce page (@/lib/web-return); the standing is read again
 *  when the sheet closes, however it closed, and the guest stays here. */
export function StripeCard({
  status,
  purchases,
  onReturn,
  onOff,
  onPayouts,
  step,
}: {
  status: PartnerStripeStatus;
  purchases: PartnerPurchase[] | null;
  onReturn: () => void;
  onOff: () => void;
  onPayouts?: () => void;
  step?: number;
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
      step={step}
      action={<StatusBox status={{ label: t(state.key), tone: state.tone }} />}
      testID="partners-stripe"
    >
      {status === "ready" ? (
        <>
          <Text role="small" tone="muted">{t("mePartners.stripeReadyBody")}</Text>
          {onPayouts ? <Button kind="secondary" pill testID="partners-see-payouts" label={t("mePartners.seePayouts")} onPress={onPayouts} /> : null}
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

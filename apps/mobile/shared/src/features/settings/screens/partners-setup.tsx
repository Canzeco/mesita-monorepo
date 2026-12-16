import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { webReturnUrl } from "@/lib/web-return";

import {
  checkCodeFree,
  CODE_MAX,
  codeShapeOk,
  createPartnerCode,
  typedCode,
  type CodeFree,
  bankFormReturned,
  PARTNER_STANDING_KEY,
  startBankForm,
  type PartnerAnswer,
  type PartnerCode,
  type PartnerStanding,
} from "../partners";

import { day, FailedLine, HERE, LiveCode, Panel, SoonPill, type TabMode } from "./partners-parts";

// REFERRALS › SETUP (MESITA-6341, MESITA-7132): Your code (To do, Active,
// Ended, Turned off) and the bank account Mesita pays the guest in. Making a
// code needs no bank account. Program off: both cards say what they will
// hold, with no button. A guest who left reads that they left.

export function SetupTab({
  mode,
  standing,
  onRetry,
}: {
  mode: TabMode;
  standing: PartnerStanding | null;
  onRetry: () => void;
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
        <Panel title={t("mePartners.bankTitle")} step={2} action={<SoonPill />} testID="partners-bank-card">
          <Text role="small" tone="muted">{t("mePartners.bankSoon")}</Text>
        </Panel>
      </>
    );
  }
  return (
    <Panel title={t("mePartners.leftTitle")} testID="partners-left">
      <Text role="small" tone="muted">{t("mePartners.leftBody")}</Text>
    </Panel>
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

/** The bank account Mesita pays the guest in (MESITA-7132). While bank
 *  payouts are closed there is no button: the card says the money is kept
 *  and paid once they open, with no date. Open, one button into Stripe's
 *  form: Add bank account, or Change account once one was added (never
 *  Remove). The form is an https page, so it opens in the browser sheet and
 *  comes back through the bounce page (@/lib/web-return); the bank account is
 *  read again when the sheet closes, however it closed. */
export function BankCard({ standing, onReturn }: { standing: PartnerStanding; onReturn: () => void }) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stripe asked for an email and the account has none.
  const [askEmail, setAskEmail] = useState(false);
  const [email, setEmail] = useState("");
  const { payoutsOpen, bankAdded, bankReady } = standing;

  const start = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const end = await startBankForm(webReturnUrl(HERE), askEmail ? email.trim() : undefined);
    if (end.kind === "url") {
      await WebBrowser.openAuthSessionAsync(end.url, Linking.createURL(HERE)).catch(() => undefined);
      await bankFormReturned();
      onReturn();
    } else if (end.kind === "email") setAskEmail(true);
    // Closed since the page was read: the next read hides the button.
    else if (end.kind === "closed") onReturn();
    else setError(t(end.key));
    setPending(false);
  };

  const state: { key: string; tone: StatusTone } = bankReady
    ? { key: "mePartners.bankReady", tone: "green" }
    : bankAdded
      ? { key: "mePartners.bankCheck", tone: "amber" }
      : { key: "mePartners.bankNone", tone: "grey" };

  return (
    <Panel
      title={t("mePartners.bankTitle")}
      action={payoutsOpen ? <StatusBox status={{ label: t(state.key), tone: state.tone }} /> : undefined}
      testID="partners-bank-card"
    >
      {payoutsOpen ? (
        <>
          <Text role="small" tone="muted">
            {t(bankReady ? "mePartners.bankReadyBody" : bankAdded ? "mePartners.bankCheckBody" : "mePartners.bankBody")}
          </Text>
          {askEmail ? (
            <Field
              testID="partners-bank-email"
              label={t("mePartners.bankEmail")}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="done"
              onSubmitEditing={() => void start()}
            />
          ) : null}
          <Button
            testID="partners-bank"
            kind={bankAdded ? "secondary" : "primary"}
            label={t(bankAdded ? "mePartners.changeAccount" : "mePartners.addBank")}
            busy={pending}
            disabled={askEmail && email.trim().length === 0}
            onPress={() => void start()}
          />
        </>
      ) : (
        <Text role="small" testID="partners-kept">{t("mePartners.keptBody")}</Text>
      )}
      {error ? <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text> : null}
    </Panel>
  );
}

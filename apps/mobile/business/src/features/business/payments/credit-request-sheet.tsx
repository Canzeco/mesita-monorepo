import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import type { BusinessT } from "../access/words";
import { attemptCredit, requestLine } from "./credit-api";
import {
  afterSend,
  answersFromDraft,
  blockSentence,
  bpsPct,
  closedReason,
  digitsOnly,
  draftFromLast,
  isMoneyQuestion,
  money,
  REQUEST_LIMIT,
  REQUEST_LIMIT_SOON,
  refusedField,
  retryDay,
  shortDay,
  sizeOpen,
  termsChangedSinceLastLine,
  TERMS_CHANGED,
  type AnswerDraft,
  type AnswerValue,
  type CreditLineCatalog,
  type CreditLineView,
  type Question,
} from "./credit";
import { Pill } from "../components/pill";

// The Credit box's request sheet (credit-box.tsx), and the codes it knows.
export const KNOWN = new Set(["rate_changed", "pending_exists", "request_id_conflict", "amount_not_in_catalog", "fx_unavailable", "fx_stale", "not_owner", "stripe_not_charging", "needs_contract", "currency_unsupported", "bad_questionnaire", "terms_changed", "size_locked", "request_limit", "accept_pending", "not_approved", "currency_mismatch", "needs_guarantor"]);

/** "Request a credit line" (web CreditLineRequestDialog): the USD sizes,
 *  the local amount and frozen rate, the server's questions, the fee, the
 *  terms, Sign and send. One request id per amount and answers; a send
 *  with no answer keeps it, so a retry replays the same request. */
export function RequestSheet({
  placeId,
  catalog,
  currency,
  lines,
  account,
  refetch,
  onPageError,
  onClose,
  t,
  lng,
}: {
  placeId: string;
  catalog: CreditLineCatalog;
  currency: string;
  lines: CreditLineView[];
  /** Setup's step 2 (MESITA-6736): while `needed`, "Sign and send" signs the
   *  Commerce agreement first, then sends the request. */
  account?: { needed: boolean; text: string | null; sign: () => Promise<string | null> };
  refetch: () => Promise<boolean>;
  onPageError: (message: string) => void;
  onClose: () => void;
  t: BusinessT;
  lng: string;
}) {
  const termsChanged = termsChangedSinceLastLine(lines, catalog);
  const [usd, setUsd] = useState<number | null>(null);
  const [requestId, setRequestId] = useState(() => Crypto.randomUUID());
  const [draft, setDraft] = useState<AnswerDraft>(() => (catalog.questionnaire ? draftFromLast(catalog.questionnaire) : {}));
  const [badField, setBadField] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitRetryAt, setLimitRetryAt] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(termsChanged);
  const [showAccount, setShowAccount] = useState(false);
  const signs = account?.needed === true;
  // The only block "Sign and send" itself clears: the unsigned Commerce agreement.
  const canRequest = catalog.can_request || (account !== undefined && catalog.blocked_by === "needs_contract");
  const option = catalog.options.find((o) => o.usd_cents === usd) ?? null;
  const optionOpen = option !== null && sizeOpen(option);
  const closed = catalog.options.filter((o) => !sizeOpen(o));
  const questions = catalog.questionnaire?.questions ?? [];

  function pick(cents: number) {
    if (cents !== usd) setRequestId(Crypto.randomUUID());
    setUsd(cents);
  }

  function answer(key: string, value: string | boolean) {
    if (draft[key] === value) return;
    setDraft((d) => ({ ...d, [key]: value }));
    setRequestId(Crypto.randomUUID());
    if (badField === key) {
      setBadField(null);
      setError(null);
    }
  }

  async function send() {
    if (!option) return;
    let questionnaire: Record<string, AnswerValue> | null = null;
    if (questions.length > 0) {
      const built = answersFromDraft(questions, draft, { blank: (label) => t("credit.answerBlank", { label }), whole: (label) => t("credit.answerWhole", { label }) });
      if (!built.ok) {
        setBadField(built.field);
        setError(built.error);
        return;
      }
      questionnaire = built.answers;
    }
    setSending(true);
    setError(null);
    setBadField(null);
    if (account && signs) {
      const refused = await account.sign();
      if (refused) {
        setSending(false);
        return setError(refused);
      }
    }
    const r = await attemptCredit(requestLine(placeId, { requestId, usdCents: option.usd_cents, fxDate: catalog.fx?.rate_date ?? null, termsVersion: catalog.terms.version, questionnaire, lang: lng }));
    setSending(false);
    const extra = r.ok ? null : r.extra;
    if (!r.ok && r.code === "bad_questionnaire") setBadField(refusedField(extra, questions));
    const next = afterSend(
      r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code ?? null, extra },
      questions.map((q) => q.key),
      { usdCents: option.usd_cents, t },
    );
    if (next.openTerms) setShowTerms(true);
    const traced = (msg: string) => (!r.ok && (!r.code || !KNOWN.has(r.code)) ? `${msg} (request ${requestId.slice(0, 8)})` : msg);
    if (next.newRequestId) setRequestId(Crypto.randomUUID());
    setLimitRetryAt(next.limitRetryAt ?? null);
    if (next.dialogError) setError(traced(next.dialogError));
    if (next.pageError) onPageError(traced(next.pageError));
    if (next.close) onClose();
    // Signed just now: the page reads it back even when the request failed.
    if (next.refresh || signs) {
      const read = await refetch();
      if (!read && r.ok) onPageError(t("credit.savedReload"));
    }
  }

  const limitDay = retryDay(limitRetryAt, lng);
  const shownError = error === REQUEST_LIMIT ? (limitDay ? t(REQUEST_LIMIT, { date: limitDay }) : t(REQUEST_LIMIT_SOON)) : error === TERMS_CHANGED ? t(TERMS_CHANGED) : error;

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <Text role="boxTitle" accessibilityRole="header">
          Request a credit line
        </Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Amount">
          {catalog.options.map((o) => {
            const isOpen = sizeOpen(o);
            const on = usd === o.usd_cents;
            return (
              <Pressable
                key={o.usd_cents}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled: sending || !isOpen }}
                disabled={sending || !isOpen}
                onPress={() => pick(o.usd_cents)}
                style={[styles.chip, on ? styles.chipOn : styles.chipOff, !isOpen && styles.dimmer]}
              >
                <Text role="button" tone={on ? "onBusiness" : "ink"} style={!isOpen ? styles.struck : undefined}>
                  {money(o.usd_cents, "USD")}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {closed.map((o) => {
          const why = closedReason(o);
          return (
            <Text key={o.usd_cents} role="caption" tone="muted">
              {t(why.key, why.values)}
            </Text>
          );
        })}
        {catalog.fx ? (
          option && optionOpen ? (
            <View>
              <Text role="heading" style={styles.num}>{`= ${money(option.local_cents, currency)}`}</Text>
              {catalog.fx.source === "identity" ? null : (
                <Text role="small" tone="muted">
                  {t("credit.rateFrozen", { rate: Number(catalog.fx.rate).toFixed(4), currency, date: shortDay(catalog.fx.rate_date, lng) })}
                </Text>
              )}
            </View>
          ) : (
            <Text role="small" tone="muted">
              {t("credit.pickAmount")}
            </Text>
          )
        ) : (
          <Text role="small" tone="danger">
            {catalog.fx_error?.error ?? t("credit.fxError")}
          </Text>
        )}
        {questions.length > 0 ? (
          <View style={styles.questions}>
            <Text role="small" tone="muted">
              {t("credit.aboutBusiness")}
            </Text>
            {questions.map((q) => (
              <QuestionField key={q.key} q={q} currency={currency} value={draft[q.key]} bad={badField === q.key} disabled={sending} onAnswer={(v) => answer(q.key, v)} t={t} />
            ))}
          </View>
        ) : null}
        <Text role="small" tone="muted">
          {t("credit.fee", { today: bpsPct(catalog.fee.fee_bps) })}
        </Text>
        {termsChanged ? (
          <View style={styles.amber}>
            <Text role="small" tone="statusAmberInk">
              {t("credit.termsChanged")}
            </Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTerms }} onPress={() => setShowTerms((v) => !v)} hitSlop={8}>
          <Text role="small" style={styles.link}>
            {showTerms ? "Hide terms" : "Read terms"}
          </Text>
        </Pressable>
        {showTerms ? (
          <View style={styles.terms}>
            <Text role="caption">{catalog.terms.text}</Text>
          </View>
        ) : null}
        {signs ? (
          <>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAccount }} onPress={() => setShowAccount((v) => !v)} hitSlop={8}>
              <Text role="small" style={styles.link}>
                {showAccount ? t("onboard.v5.hideAccount") : t("onboard.v5.readAccount")}
              </Text>
            </Pressable>
            {showAccount && account?.text ? (
              <View style={styles.terms}>
                <Text role="caption">{account.text}</Text>
              </View>
            ) : null}
          </>
        ) : null}
        <Text role="small" tone="muted">
          {t("credit.signingAs", { name: catalog.signer.name ?? catalog.signer.email ?? "the owner" })}
        </Text>
      </ScrollView>
      {!canRequest ? (
        <View style={styles.amber}>
          <Text role="small" tone="statusAmberInk">
            {blockSentence(catalog.blocked_by, t) ?? t("credit.block.closed")}
          </Text>
        </View>
      ) : null}
      {shownError ? (
        <Text role="small" tone="danger" accessibilityRole="alert" style={styles.sheetError}>
          {shownError}
        </Text>
      ) : null}
      <View style={styles.foot2}>
        <Pill head label="Cancel" disabled={sending} onPress={onClose} />
        <Pill head primary label={sending ? "Sending…" : signs ? "Sign and send" : "Send request"} disabled={!option || !optionOpen || !catalog.fx || sending || !canRequest || (signs && !account?.text)} onPress={() => void send()} />
      </View>
    </View>
  );
}

/** "MX$" · "US$": what the one money format puts in front of an amount. */
function currencyPrefix(currency: string): string {
  const zero = money(0, currency);
  return zero.endsWith("0") && zero.length > 1 ? zero.slice(0, -1) : `${currency.toUpperCase()} `;
}

function QuestionField({
  q,
  currency,
  value,
  bad,
  disabled,
  onAnswer,
  t,
}: {
  q: Question;
  currency: string;
  value: string | boolean | undefined;
  bad: boolean;
  disabled: boolean;
  onAnswer: (value: string | boolean) => void;
  t: BusinessT;
}) {
  const text = typeof value === "string" ? value : "";
  const label = (
    <Text role="label" tone={bad ? "danger" : "ink"}>
      {q.label}
    </Text>
  );
  const hint = q.hint ? (
    <Text role="caption" tone="muted">
      {q.hint}
    </Text>
  ) : null;
  if (q.kind === "boolean" || q.kind === "choice") {
    const options: { value: string | boolean; label: string }[] =
      q.kind === "boolean"
        ? [
            { value: true, label: "Yes" },
            { value: false, label: "No" },
          ]
        : q.options;
    return (
      <View style={styles.question}>
        {label}
        {q.kind === "choice" && text === "" ? (
          <Text role="caption" tone="muted">
            {t("credit.pickOne")}
          </Text>
        ) : null}
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={q.label}>
          {options.map((o) => {
            const on = value === o.value;
            return (
              <Pressable
                key={String(o.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled }}
                disabled={disabled}
                onPress={() => onAnswer(o.value)}
                style={[styles.chip, on ? styles.chipOn : styles.chipOff]}
              >
                <Text role="button" tone={on ? "onBusiness" : "ink"}>
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {hint}
      </View>
    );
  }
  const moneyField = isMoneyQuestion(q);
  return (
    <View style={styles.question}>
      {label}
      <View style={[styles.input, bad && styles.inputBad]}>
        {moneyField ? <Text tone="muted">{currencyPrefix(currency)}</Text> : null}
        <TextInput
          accessibilityLabel={moneyField ? `${q.label}, in ${currency.toUpperCase()}` : q.label}
          editable={!disabled}
          value={text}
          maxLength={q.kind === "text" ? q.max : undefined}
          keyboardType={q.kind === "integer" ? "number-pad" : "default"}
          autoComplete="off"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          placeholderTextColor={colors.muted}
          onChangeText={(v) => onAnswer(q.kind === "integer" ? digitsOnly(v, q.min < 0) : v)}
          style={styles.bare}
        />
      </View>
      {hint}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  link: { color: colors.ink, fontWeight: "600", textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
  sheet: { gap: space.lg, paddingBottom: space.xl },
  foot2: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, paddingTop: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { height: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.full },
  chipOn: { backgroundColor: colors.business },
  chipOff: { backgroundColor: colors.fill },
  dimmer: { opacity: 0.4 },
  struck: { textDecorationLine: "line-through" },
  questions: { gap: space.lg, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  question: { gap: 6 },
  input: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  inputBad: { borderColor: colors.danger },
  bare: { flex: 1, ...type.body, lineHeight: undefined, color: colors.ink, paddingVertical: 10 },
  amber: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusAmber },
  terms: { padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft },
  sheetError: { paddingTop: space.sm },
});

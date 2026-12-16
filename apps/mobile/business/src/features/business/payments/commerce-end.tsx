import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { day } from "../monitor/model";
import { previewCommerceEnd, terminateCommerce, type CommerceAccount } from "./commerce";
import { attempt } from "./rules";

// THE END OF A COMMERCE ACCOUNT (MESITA-7124; web TerminateCommerce and
// CommerceEnded). The owner's three steps in one sheet: what it does, what the
// restaurant will owe (read when asked, checked again by the server), a typed
// word. Then the page is one card: what is owed.

const WAITS = ["purchase_in_flight", "bill_in_flight", "bid_in_flight"];

export function TerminateCommerce({ placeId, onEnded, t }: { placeId: string; onEnded: () => Promise<unknown>; t: BusinessT }) {
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [account, setAccount] = useState<CommerceAccount | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = t("commerce.word");
  const said = (r: { error: string; code?: string | null }) => (r.code && WAITS.includes(r.code) ? t(`commerce.wait_${r.code}`) : r.error || t("commerce.failed"));

  async function read(): Promise<CommerceAccount | null> {
    setBusy(true);
    const r = await attempt(previewCommerceEnd(placeId));
    setBusy(false);
    if (!r.ok) {
      setError(said(r));
      return null;
    }
    setAccount(r.data);
    return r.data;
  }
  function close() {
    if (busy) return;
    setStep(0);
    setTyped("");
    setError(null);
  }
  async function next() {
    setError(null);
    if (step === 1) {
      const a = await read();
      if (a?.in_flight) setError(t(`commerce.wait_${a.in_flight}`));
      else if (a) setStep(2);
      return;
    }
    if (step === 2) return setStep(3);
    if (!account) return;
    setBusy(true);
    const r = await attempt(terminateCommerce(placeId, account.commerce_account_id, account.owed_cents));
    setBusy(false);
    if (r.ok) {
      setStep(0);
      setTyped("");
      await onEnded();
      return;
    }
    if (r.code !== "amount_changed") return setError(said(r));
    const now = await read();
    setTyped("");
    setStep(2);
    if (now) setError(t("commerce.changed", { amount: moneyLabel(now.owed_cents, now.currency) }));
  }

  const title =
    step === 3
      ? t("commerce.title3", { word })
      : step === 2 && account
        ? account.owed_cents > 0
          ? t("commerce.title2", { amount: moneyLabel(account.owed_cents, account.currency) })
          : t("commerce.title2Zero")
        : t("commerce.title1");
  const lines =
    step === 2 && account
      ? [
          account.guests > 0 ? t("commerce.guests", { count: account.guests }) : null,
          account.gifts > 0 ? t("commerce.gifts", { count: account.gifts }) : null,
          account.bids > 0 ? t("commerce.bids", { count: account.bids }) : null,
        ]
      : step === 3
        ? []
        : [t("commerce.does1"), t("commerce.does2"), t("commerce.does3")];
  const label = busy ? t(step === 3 ? "commerce.busy" : "commerce.reading") : t(step === 3 ? "commerce.confirm" : "commerce.next");

  return (
    <>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setStep(1)} style={styles.quiet}>
        <Text role="small" tone="muted" style={styles.underline}>
          {t("commerce.terminate")}
        </Text>
      </Pressable>
      <Sheet open={step > 0} onClose={close}>
        <View style={styles.sheet}>
          <Text role="boxTitle" accessibilityRole="header">
            {title}
          </Text>
          {[...lines, t("commerce.final")].map((line) =>
            line ? (
              <Text key={line} role="small" tone="muted">
                {line}
              </Text>
            ) : null,
          )}
          {step === 3 ? (
            <TextInput
              accessibilityLabel={title}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect={false}
              editable={!busy}
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              value={typed}
              onChangeText={setTyped}
              style={styles.input}
            />
          ) : null}
          {error ? (
            <Text role="small" tone="danger" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <View style={styles.foot}>
            <Pill head label={t("commerce.cancel")} disabled={busy} onPress={close} />
            <Pill head primary label={label} disabled={busy || (step === 3 && typed.trim().toUpperCase() !== word)} onPress={() => void next()} />
          </View>
        </View>
      </Sheet>
    </>
  );
}

/** The whole page once the account ended: nothing sells, signs or connects
 *  until Mesita opens the next one. */
export function CommerceEnded({ account, timezone, t, lng }: { account: CommerceAccount; timezone: string; t: BusinessT; lng: string }) {
  const amount = moneyLabel(account.owed_cents, account.currency);
  const owes = account.status === "payment_due" || account.status === "in_collection";
  return (
    <PlainCard title={t("commerce.endedTitle")} sub={account.terminated_at ? t("commerce.endedOn", { date: day(account.terminated_at, timezone, lng) }) : undefined}>
      <FreeRow>
        {owes ? (
          <>
            <Text role="strong" style={styles.num}>
              {t("commerce.owes", { amount })}
            </Text>
            {account.guests > 0 ? (
              <Text role="small" tone="muted">
                {t("commerce.owesTo", { count: account.guests })}
              </Text>
            ) : null}
            {/* MESITA-7128: the Pay button goes here. */}
          </>
        ) : (
          <>
            <Text role="small">{account.status === "clearing" ? t("commerce.clearing", { amount }) : t("commerce.settled")}</Text>
            {account.status === "settled" ? (
              <Text role="small" tone="muted">
                {t("commerce.reopen")}
              </Text>
            ) : null}
          </>
        )}
      </FreeRow>
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  quiet: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: space.xs },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
  sheet: { gap: space.md, paddingBottom: space.xl },
  input: { height: 48, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, ...type.body, lineHeight: undefined, color: colors.ink },
  foot: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, paddingTop: space.sm },
});

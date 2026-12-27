import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import {
  businessColors as colors,
  maxFontSizeMultiplier,
  radius,
  space,
  type,
} from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { day } from "../monitor/model";
import {
  previewCommerceEnd,
  startDebtPayment,
  terminateCommerce,
  type CommerceAccount,
} from "./commerce";
import { attempt } from "./rules";

// THE END OF A COMMERCE ACCOUNT (MESITA-7124; web TerminateCommerce and
// CommerceEnded). The owner's three steps in one sheet: what it does, what the
// restaurant will owe (read when asked, checked again by the server), a typed
// word. Its button is Settings › Place's (MESITA-7751). Then Payments is one card: what is owed, and its payment.

const WAITS = ["purchase_in_flight", "bill_in_flight", "bid_in_flight"];

export function TerminateCommerce({
  placeId,
  onEnded,
  t,
}: {
  placeId: string;
  onEnded: () => Promise<unknown>;
  t: BusinessT;
}) {
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [account, setAccount] = useState<CommerceAccount | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = t("commerce.word");
  const said = (r: { error: string; code?: string | null }) =>
    r.code && WAITS.includes(r.code)
      ? t(`commerce.wait_${r.code}`)
      : r.error || t("commerce.failed");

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
    const r = await attempt(
      terminateCommerce(
        placeId,
        account.commerce_account_id,
        account.owed_cents,
      ),
    );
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
    if (now)
      setError(
        t("commerce.changed", {
          amount: moneyLabel(now.owed_cents, now.currency),
        }),
      );
  }

  const title =
    step === 3
      ? t("commerce.title3", { word })
      : step === 2 && account
        ? account.owed_cents > 0
          ? t("commerce.title2", {
              amount: moneyLabel(account.owed_cents, account.currency),
            })
          : t("commerce.title2Zero")
        : t("commerce.title1");
  const lines =
    step === 2 && account
      ? [
          account.guests > 0
            ? t("commerce.guests", { count: account.guests })
            : null,
          account.gifts > 0
            ? t("commerce.gifts", { count: account.gifts })
            : null,
          account.bids > 0 ? t("commerce.bids", { count: account.bids }) : null,
        ]
      : step === 3
        ? [t("commerce.final")]
        : [t("commerce.does1"), t("commerce.does2"), t("commerce.does3")];
  const label = busy
    ? t(step === 3 ? "commerce.busy" : "commerce.reading")
    : t(step === 3 ? "commerce.confirm" : "commerce.next");

  return (
    <>
      <Pill
        label={t("commerce.confirm")}
        hint={t("commerce.terminate")}
        onPress={() => setStep(1)}
      />
      <Sheet open={step > 0} onClose={close}>
        <View style={styles.sheet}>
          <Text role="boxTitle" accessibilityRole="header">
            {title}
          </Text>
          {lines.map((line) =>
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
            <Pill
              head
              label={t("commerce.cancel")}
              disabled={busy}
              onPress={close}
            />
            <Pill
              head
              primary
              label={label}
              disabled={
                busy || (step === 3 && typed.trim().toUpperCase() !== word)
              }
              onPress={() => void next()}
            />
          </View>
        </View>
      </Sheet>
    </>
  );
}

/** The whole page once the account ended: what is owed and the one way to pay
 *  it, its payment on the way, then settled. Nothing sells, signs or connects
 *  until Mesita opens the next one. */
export function CommerceEnded({
  placeId,
  account,
  timezone,
  onPaid,
  t,
  lng,
}: {
  placeId: string;
  account: CommerceAccount;
  timezone: string;
  onPaid: () => Promise<unknown>;
  t: BusinessT;
  lng: string;
}) {
  const debt = account.debt ?? null;
  const payment = debt?.payment ?? null;
  const amount = moneyLabel(account.owed_cents, account.currency);
  const owes =
    account.status === "payment_due" || account.status === "in_collection";
  const sentBack =
    payment?.status === "refunded" || payment?.status === "disputed";
  // A date inside a sentence: a short month may end in its own period.
  const on = (iso: string, zone: string) =>
    day(iso, zone, lng).replace(/\.$/, "");
  // Stripe's day is a UTC day; read in the place's time it would be the one before.
  const arrives = payment?.available_on
    ? on(payment.available_on, "UTC")
    : null;
  const note =
    debt?.blocked === "payment_in_review"
      ? t("commerce.review")
      : debt?.blocked
        ? t("commerce.ask")
        : sentBack
          ? t("commerce.returned")
          : null;
  const clearing = account.status === "clearing";
  const line = owes
    ? t("commerce.owes", { amount })
    : clearing
      ? t("commerce.clearing", {
          amount: payment
            ? moneyLabel(payment.total_cents, account.currency)
            : amount,
        })
      : t("commerce.settled");
  const small = owes
    ? account.guests > 0
      ? t("commerce.owesTo", { count: account.guests })
      : null
    : clearing
      ? arrives
        ? t("commerce.arrives", { date: arrives })
        : null
      : [
          payment?.paid_at
            ? t("commerce.paidOn", { date: on(payment.paid_at, timezone) })
            : null,
          t("commerce.reopen"),
        ]
          .filter(Boolean)
          .join(" ");
  const refunds = account.refunds ?? null;
  return (
    <>
      <PlainCard
        title={t("commerce.endedTitle")}
        sub={
          account.terminated_at
            ? t("commerce.endedOn", {
                date: day(account.terminated_at, timezone, lng),
              })
            : undefined
        }
      >
        <FreeRow style={styles.said}>
          <Text role="strong" style={styles.num}>
            {line}
          </Text>
          {small ? (
            <Text role="small" tone="muted">
              {small}
            </Text>
          ) : null}
          {owes && note ? <Text role="small">{note}</Text> : null}
          {account.status === "in_collection" &&
          account.can_pay &&
          debt?.quote ? (
            <Text role="small">{t("commerce.collection")}</Text>
          ) : null}
        </FreeRow>
        {owes && account.can_pay && debt?.quote ? (
          <PayDebt
            placeId={placeId}
            accountId={account.commerce_account_id}
            currency={account.currency}
            quote={debt.quote}
            onPaid={onPaid}
            t={t}
            lng={lng}
          />
        ) : null}
      </PlainCard>
      {refunds?.rows.length ? (
        // MESITA-8053 (web CommerceRefunds): each guest's refund; nothing to press.
        <PlainCard
          title={t("commerce.refundsTitle")}
          sub={t("commerce.refundsSub")}
        >
          {refunds.rows.map((r) => (
            <FreeRow key={r.id} style={styles.refund}>
              <View style={styles.grow}>
                <Text role="body" numberOfLines={1}>
                  {r.guest ?? t("commerce.refundsGuest")}
                </Text>
                <Text role="small" tone="muted">
                  {t(`commerce.refund_${r.status}`)}
                </Text>
              </View>
              <Text role="strong" style={styles.num}>
                {moneyLabel(r.amount_cents, r.currency)}
              </Text>
            </FreeRow>
          ))}
          {refunds.more ? (
            <FreeRow>
              <Text role="small" tone="muted">
                {t("commerce.refundsMore", { count: refunds.rows.length })}
              </Text>
            </FreeRow>
          ) : null}
        </PlainCard>
      ) : null}
    </>
  );
}

/** The card fee on its own line, the total, and one button to Stripe's page
 *  (MESITA-7128, web PayDebt). The server works out every amount again. */
function PayDebt({
  placeId,
  accountId,
  currency,
  quote,
  onPaid,
  t,
  lng,
}: {
  placeId: string;
  accountId: string;
  currency: string;
  quote: NonNullable<NonNullable<CommerceAccount["debt"]>["quote"]>;
  onPaid: () => Promise<unknown>;
  t: BusinessT;
  lng: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    const path = `/business/place/${placeId}/payments`;
    const r = await attempt(
      startDebtPayment(placeId, accountId, webReturnUrl(path), lng),
    );
    if (r.ok) {
      const end = await openCheckout(r.data, path);
      if (end.kind === "failed") setError(t("commerce.payFailed"));
    } else setError(r.error || t("commerce.payFailed"));
    // The read asks Stripe, so a payment shows at once; a refusal's reason too.
    await onPaid();
    setBusy(false);
  }

  const rows = [
    { label: t("commerce.fee"), cents: quote.fee_cents, total: false },
    ...(quote.late_cents > 0
      ? [{ label: t("commerce.late"), cents: quote.late_cents, total: false }]
      : []),
    { label: t("commerce.total"), cents: quote.total_cents, total: true },
  ];
  return (
    <>
      {rows.map((r) => (
        <FreeRow key={r.label} style={styles.amount}>
          <Text
            role={r.total ? "strong" : "small"}
            tone={r.total ? undefined : "muted"}
            style={styles.grow}
          >
            {r.label}
          </Text>
          <Text role={r.total ? "strong" : "small"} style={styles.num}>
            {moneyLabel(r.cents, currency)}
          </Text>
        </FreeRow>
      ))}
      <FreeRow style={styles.said}>
        <Pill
          head
          primary
          label={
            busy
              ? t("commerce.opening")
              : t("commerce.pay", {
                  amount: moneyLabel(quote.total_cents, currency),
                })
          }
          disabled={busy}
          onPress={() => void pay()}
        />
        {error ? (
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </FreeRow>
    </>
  );
}

const styles = StyleSheet.create({
  num: { fontVariant: ["tabular-nums"] },
  said: { gap: space.xs },
  refund: { flexDirection: "row", alignItems: "center", gap: space.md },
  amount: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1 },
  sheet: { gap: space.md, paddingBottom: space.xl },
  input: {
    height: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    ...type.body,
    lineHeight: undefined,
    color: colors.ink,
  },
  foot: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: space.sm,
    paddingTop: space.sm,
  },
});

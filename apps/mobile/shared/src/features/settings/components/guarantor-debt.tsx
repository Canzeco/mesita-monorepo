import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { FieldError } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { openCheckout } from "@/lib/web-return";
import { colors, radius, space } from "@/theme";

import { guarantorDebtPath, readGuarantorDebt, startGuarantorDebt, type GuarantorDebt, type GuarantorDebtOf } from "../guarantor";

/** WHAT THE PLACE THEY SIGNED FOR OWES (MESITA-7130): on their signed link
 *  and from their notice. Nothing at all when there is no debt of theirs:
 *  `alone` (the notice's page) says so instead of an empty page. */
export function GuarantorDebtCard({ of, alone = false }: { of: GuarantorDebtOf; alone?: boolean }) {
  const t = useT();
  const read = useQuery({ queryKey: ["guarantor-debt", of], queryFn: ({ signal }) => readGuarantorDebt(of, signal) });
  const copy = useErrorCopy(read.error);
  if (read.isPending) return alone ? <Skeleton style={styles.wait} /> : null;
  if (read.isError) return <ErrorState title={t("me.guarantor.openFailed")} message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void read.refetch()} />;
  if (!read.data) return alone ? <Text role="body">{t("me.guarantor.debt.nothing")}</Text> : null;
  const debt = read.data;
  const pay = async () => {
    try {
      const end = await openCheckout(await startGuarantorDebt(debt.commerce_account_id), guarantorDebtPath(debt.commerce_account_id));
      return end.kind !== "failed";
    } catch {
      return false;
    } finally {
      // The read asks Stripe, so a payment shows at once; a refusal's reason too.
      await read.refetch();
    }
  };
  return <GuarantorDebtView debt={debt} onPay={pay} />;
}

/** The debt, its card fee and total, one button; then on its way, then paid. */
function GuarantorDebtView({ debt, onPay }: { debt: GuarantorDebt; onPay: () => Promise<boolean> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { payment, quote, place_name: place, currency } = debt;
  const day = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString(guestTag(), { dateStyle: "long", timeZone });
  const cash = (cents: number) => moneyLabel(cents, currency);

  if (debt.status === "clearing" || debt.status === "settled") {
    const clearing = debt.status === "clearing";
    return (
      <View style={styles.box}>
        <Text role="title">{clearing ? t("me.guarantor.debt.clearing", { amount: cash(payment?.total_cents ?? debt.owed_cents) }) : t("me.guarantor.debt.settled", { place })}</Text>
        <Text role="body">
          {/* Stripe's day is a UTC day. */}
          {!clearing ? t("me.guarantor.debt.settledNote") : payment?.available_on ? t("me.guarantor.debt.arrives", { date: day(payment.available_on, "UTC") }) : t("me.guarantor.debt.clearingNote")}
        </Text>
      </View>
    );
  }

  const sentBack = payment?.status === "refunded" || payment?.status === "disputed";
  const note = debt.blocked === "payment_in_review" ? "review" : debt.blocked ? "ask" : sentBack ? "returned" : debt.status === "in_collection" ? "collection" : null;
  const rows = quote
    ? [
        { label: t("me.guarantor.debt.fee"), cents: quote.fee_cents, total: false },
        ...(quote.late_cents > 0 ? [{ label: t("me.guarantor.debt.late"), cents: quote.late_cents, total: false }] : []),
        { label: t("me.guarantor.debt.total"), cents: quote.total_cents, total: true },
      ]
    : [];
  const pay = () => {
    setBusy(true);
    setFailed(false);
    void onPay().then((ok) => {
      setFailed(!ok);
      setBusy(false);
    });
  };
  return (
    <View style={styles.box}>
      <Text role="title">{t("me.guarantor.debt.owes", { place, amount: cash(debt.owed_cents) })}</Text>
      <Text role="body">{t("me.guarantor.debt.why", { ended: day(debt.ended_at), signed: day(debt.signed_at) })}</Text>
      {note ? <Text role="body">{t(`me.guarantor.debt.${note}`)}</Text> : null}
      {rows.length > 0 ? (
        <View>
          {rows.map((r) => (
            <View key={r.label} style={styles.row}>
              <Text role={r.total ? "strong" : "body"} style={styles.grow}>
                {r.label}
              </Text>
              <Text role={r.total ? "strong" : "body"}>{cash(r.cents)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {failed ? <FieldError>{t("me.guarantor.debt.payFailed")}</FieldError> : null}
      {quote ? <Button label={t("settings.label.pay", { amount: cash(quote.total_cents) })} busy={busy} onPress={pay} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wait: { height: 240 },
  box: { padding: space.lg, gap: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper },
  row: { flexDirection: "row", gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border },
  grow: { flex: 1 },
});

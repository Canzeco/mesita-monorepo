import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";

import { DEFAULT_CURRENCY, moneyLabel } from "@/generated/shared/lib/money";
import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Text } from "@/components/text";
import { deleteMyAccount, signOut, unpaidRefund } from "@/features/auth";
import { heldByCurrency, refundPath, walletQuery } from "@/features/wallet";
import { errorCopy, useErrorCopy } from "@/lib/error-copy";
import { space } from "@/theme";

import { useT } from "@/lib/i18n/useT";

/** Shows the credits still held, one line per currency, then asks, then
 *  closes the account. A refusal or a failed request is said in an alert and
 *  the account stays; the button waits while the request runs. */
export function DeleteScreen() {
  const t = useT();
  const router = useRouter();
  const query = useQuery(walletQuery(heldByCurrency));
  const copy = useErrorCopy(query.error);
  const [busy, setBusy] = useState(false);
  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} onRetry={() => void query.refetch()} />;
  const labels = query.data.length > 0 ? query.data.map((held) => moneyLabel(held.cents, held.currency)) : [moneyLabel(0, DEFAULT_CURRENCY)];
  const close = (confirmed = false) => {
    setBusy(true);
    deleteMyAccount(confirmed).then(
      () => void signOut(),
      (err: unknown) => {
        setBusy(false);
        // MESITA-7124: Mesita still has to pay this guest; they choose again.
        const unpaid = unpaidRefund(err);
        if (unpaid) {
          Alert.alert(t("me.delete.unpaidTitle"), t("me.delete.unpaidBody", { amount: unpaid.amount }), [
            { text: t("settings.label.keepMyAccount"), style: "cancel" },
            ...(unpaid.refundIds.length > 0 ? [{ text: t("settings.label.seeMyRefund"), onPress: () => router.push(refundPath(unpaid.refundIds) as Href) }] : []),
            { text: t("app.label.deleteAccount"), style: "destructive", onPress: () => close(true) },
          ]);
          return;
        }
        const failed = errorCopy(err, false);
        Alert.alert(t("me.delete.failedTitle"), failed.offline ? t("app.error.offline") : failed.message);
      },
    );
  };
  const ask = () =>
    Alert.alert(t("me.delete.askTitle"), t("me.delete.askBody", { amount: labels.join(" + ") }), [
      { text: t("settings.label.keepMyAccount"), style: "cancel" },
      { text: t("app.label.deleteAccount"), style: "destructive", onPress: () => close() },
    ]);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      {labels.map((label) => (
        <Text key={label} role="title">{label}</Text>
      ))}
      <Text role="body">{t("me.delete.body")}</Text>
      <Button label={t("app.label.deleteAccount")} kind="danger" busy={busy} onPress={ask} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md },
});

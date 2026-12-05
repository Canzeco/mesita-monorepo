import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";

import { getReceipt } from "../api";
import { useT } from "@/lib/i18n/useT";
import { guestTag } from "@/lib/i18n/date-tag";

// The time in the guest's language (MESITA-5954), not the device's default.
function when(iso: string): string {
  return new Date(iso).toLocaleTimeString(guestTag(), { hour: "numeric", minute: "2-digit" });
}

/** A paid bill's proof. */
export function ReceiptScreen({ id }: { id: string }) {
  const t = useT();
  const query = useQuery({ queryKey: ["receipt", id], queryFn: ({ signal }) => getReceipt(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const proof = query.data;
  const line = proof.refunded
    ? `Refunded ${proof.refunded}`
    : proof.seenAt
      ? t("pay.receipt.seen", { time: when(proof.seenAt) })
      : proof.paidAt
        ? `Paid · ${when(proof.paidAt)}`
        : proof.status;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {proof.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <Text role="title">{proof.place}</Text>
      <Text role="label">{line}</Text>
      <Text role="body">{`${t("tickets.gift.amount")} · ${proof.amount}`}</Text>
      <Text role="body">{`Credits · ${proof.credit}`}</Text>
      <Text role="body">{`${t("pay.code.rowTip")} · ${proof.tip}`}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
});

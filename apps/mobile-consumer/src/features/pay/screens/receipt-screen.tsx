import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";

import { placeTz } from "@/generated/shared/lib/place-time";
import { useT } from "@/lib/i18n/useT";
import { guestTag } from "@/lib/i18n/date-tag";

import { getReceipt, type Receipt } from "../api";

/** The day and the time, in the guest's language (MESITA-5954) and on the
 *  place's clock (MESITA-5994): a receipt opened next week still says which
 *  day it was paid. consumer-payment-get sends no zone, so the place-time
 *  rule's market zone stands in, as for any place without one. */
function when(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleString(guestTag(), {
    timeZone: placeTz(null),
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The status line (MESITA-5994): every case from the catalog, never the
 *  server's raw word. A status the app does not know reads as not paid. */
function statusKey(status: string): string {
  switch (status) {
    case "open":
    case "opening":
      return "pay.receipt.status.open";
    case "expired":
      return "pay.receipt.status.expired";
    case "failed":
      return "pay.receipt.status.failed";
    case "needs_review":
      return "pay.receipt.status.review";
    default:
      return "pay.receipt.status.notPaid";
  }
}

function statusLine(proof: Receipt, t: ReturnType<typeof useT>): string {
  if (proof.refunded) return t("pay.receipt.refunded", { amount: proof.refunded });
  if (proof.seenAt) return t("pay.receipt.seen", { time: when(proof.seenAt) });
  if (proof.paidAt) return t("pay.receipt.paid", { time: when(proof.paidAt) });
  return t(statusKey(proof.status));
}

/** A paid bill's proof. */
export function ReceiptScreen({ id }: { id: string }) {
  const t = useT();
  const query = useQuery({ queryKey: ["receipt", id], queryFn: ({ signal }) => getReceipt(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const proof = query.data;
  const line = statusLine(proof, t);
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

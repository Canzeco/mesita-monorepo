import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { getVisit } from "../visit";
import { useT } from "@/lib/i18n/useT";
import { guestTag } from "@/lib/i18n/date-tag";

function when(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  // The guest's language (MESITA-5954): "sáb, 5 dic · 19:30".
  const tag = guestTag();
  return `${date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric" })} · ${date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit" })}`;
}

function Line({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <View style={styles.line}>
      <View style={styles.words}>
        <Text role="small">{label}</Text>
        {sub ? <Text role="caption" tone="muted">{sub}</Text> : null}
      </View>
      <Text role="label">{value}</Text>
    </View>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text role="strong">{title}</Text>
      {children}
    </View>
  );
}

/** One visit: the receipt, how it was paid, and the details. */
export function VisitScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const query = useQuery({ queryKey: ["visit", id], queryFn: ({ signal }) => getVisit(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const visit = query.data;
  if (!visit) return <Text role="body">{t("tickets.visit.loadFailed")}</Text>;
  // The catalog status alone (MESITA-5804), never the older tab word.
  const paid = visit.state.key === "completed";
  const open = visit.state.key === "in_progress";
  const unpaid = !paid && !open;
  const showReceipt = visit.bill != null || !unpaid;
  const typedBy = visit.guestTyped ? null : t("tickets.visit.theWaiter");
  const tipValue = visit.tipCents > 0 ? visit.tip : t("tickets.visit.noTip");
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {visit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <Text role="title">{visit.billCents == null && visit.tipCents === 0 && visit.creditCents === 0 ? t("tickets.visit.noBill") : visit.total}</Text>
      {/* The row's one status, word and colour, from the catalog (MESITA-5580). */}
      <View style={styles.status}><StatusBox status={visit.state} /></View>
      <Text role="body">{visit.place}</Text>
      <Text role="caption" tone="muted">{when(visit.paidAt ?? visit.openedAt ?? visit.billedAt)}</Text>
      {visit.stateNote ? <Text role="small" tone="muted">{visit.stateNote}</Text> : showReceipt ? null : <Text role="small" tone="muted">{t("tickets.visit.nothingCharged")}</Text>}
      {showReceipt && visit.bill ? (
        <Panel title={unpaid ? t("tickets.visit.theBill") : "Receipt"}>
          <Line label="Bill" value={visit.bill} />
          <Line label="Tip" value={tipValue} sub={visit.suggestedTip ? t("tickets.visit.waiterSuggested", { amount: visit.suggestedTip }) : null} />
          <Line label={t("tickets.visit.total")} value={visit.total} />
        </Panel>
      ) : null}
      {showReceipt && !unpaid ? (
        <Panel title="Paid with">
          {visit.creditCents > 0 ? <Line label="Credits" value={visit.credit} sub={t("tickets.visit.creditAt", { place: visit.place })} /> : null}
          {visit.cardCents > 0 ? <Line label={t("tickets.visit.partCard")} value={visit.card} /> : null}
          {visit.cashCents > 0 ? <Line label={t("pay.code.cashOrCard")} value={visit.cash} sub={t("pay.guest.paidWaiter")} /> : null}
          {visit.creditCents === 0 && visit.cardCents === 0 && visit.cashCents === 0 ? <Line label={t("tickets.visit.noMethod")} value="" /> : null}
        </Panel>
      ) : null}
      <Panel title={t("tickets.gift.details")}>
        {visit.bill && typedBy ? <Line label={t("tickets.visit.typedBy")} value={typedBy} /> : null}
        {visit.ticket ? <Line label="Ticket" value={`#${visit.ticket}`} /> : null}
        <Line label={t("tickets.visit.number")} value={visit.id.slice(0, 8).toUpperCase()} />
      </Panel>
      {/* Only while the bill is open (MESITA-5309): a paid visit has nothing to pay. */}
      {open ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/pay/code")} style={styles.action}>
          <Text role="label" tone="onInk">{t("pay.payBill")}</Text>
        </Pressable>
      ) : null}
      {visit.placeId ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/place/[id]", params: { id: visit.placeId! } })}>
          <Text role="label">Open the place</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  status: { flexDirection: "row" },
  panel: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  words: { flex: 1, gap: 2 },
  action: { minHeight: 48, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});

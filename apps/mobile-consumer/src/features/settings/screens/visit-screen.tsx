import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "expo-router";
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { toWallet, walletQuery } from "@/features/wallet";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { getVisit, VISIT_READ_MS, visitPhase, type Visit } from "../visit";
import { useT } from "@/lib/i18n/useT";
import { when } from "@/lib/when";

/** Product names: English in every language (MESITA-5821). */
const PREPAY_NAME: Record<string, string> = {
  voucher_200: "Small Bonus",
  voucher_1000: "Medium Bonus",
  voucher_5000: "Big Bonus",
  voucher_welcome: "Welcome Bonus",
};

/** Past this long in Confirming the guest may leave (the web's MESITA-4524). */
const CONFIRM_SLOW_MS = 20_000;

function Line({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: string | null; icon?: ReactNode }) {
  return (
    <View style={styles.line}>
      {icon}
      <View style={styles.words}>
        <Text role="small">{label}</Text>
        {sub ? <Text role="caption" tone="muted">{sub}</Text> : null}
      </View>
      {typeof value === "string" ? <Text role="label">{value}</Text> : value}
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

/** "ready in 58 min", "ready" once due (the web's readyWords). */
function readyWords(back: NonNullable<Visit["back"]>, now: number, t: ReturnType<typeof useT>): string {
  const at = back.availableAt ? Date.parse(back.availableAt) : Number.NaN;
  if (!back.pending || !Number.isFinite(at)) return t("pay.guest.ready");
  if (at <= now) return t("pay.guest.readySoon");
  const min = Math.ceil((at - now) / 60_000);
  return t("pay.guest.readyIn", { time: min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min` });
}

/** One visit, the bill read by its id (the web's /wallet/bill/<id>,
 *  GuestTabView): a bill still the waiter's opens Pay Bill's QR screen;
 *  while the waiter's Confirm runs it reads every 2 s and says
 *  "Confirming…"; a paid one is its receipt, "Confirmed by staff"; one that
 *  ended unpaid offers a new ticket. */
export function VisitScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => sub.remove();
  }, []);
  const query = useQuery({
    queryKey: ["visit", id],
    queryFn: ({ signal }) => getVisit(id, signal),
    refetchInterval: (q) => {
      const v = q.state.data;
      return v && active && visitPhase({ statusKey: v.state.key, signing: v.signing }) === "confirming" ? VISIT_READ_MS : false;
    },
  });
  const visit = query.data ?? null;
  const phase = visit ? visitPhase({ statusKey: visit.state.key, signing: visit.signing }) : null;
  // The guest's credits left at the place, from the one wallet read.
  const wallet = useQuery({ ...walletQuery(toWallet), enabled: phase === "paid" && (visit?.creditCents ?? 0) > 0 });
  const left = visit?.placeId ? (wallet.data?.cards.find((c) => c.placeId === visit.placeId) ?? null) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== "confirming" && !(phase === "paid" && visit?.back?.pending)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase, visit?.back?.pending]);
  // A bill still open is the waiter's (MESITA-4823): Pay Bill's QR screen follows it.
  useEffect(() => {
    if (phase === "live" && visit) router.replace({ pathname: "/pay/code", params: { billId: visit.id } });
  }, [phase, visit, router]);

  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError && !visit) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!visit) {
    return (
      <EmptyState
        icon="receipt"
        title={t("tickets.visit.loadFailed")}
        action={{ label: t("tickets.backToTickets"), onPress: () => backToTickets(router, "visits") }}
      />
    );
  }
  if (phase === "live") return <Skeleton style={styles.fill} />;
  if (phase === "confirming") {
    const slow = visit.updatedAt ? now - Date.parse(visit.updatedAt) > CONFIRM_SLOW_MS : false;
    return (
      <View style={[styles.fill, styles.centered]} accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.ink} />
        <Text role="title">Confirming…</Text>
        {slow ? <Text role="small" tone="muted" style={styles.center}>{t("pay.guest.slow")}</Text> : null}
      </View>
    );
  }

  const paid = phase === "paid";
  const ended = phase === "ended";
  const typedBy = visit.guestTyped ? null : t("tickets.visit.theWaiter");
  const tipValue = visit.tipCents > 0 ? visit.tip : t("tickets.visit.noTip");
  const m = (cents: number) => moneyLabel(cents, visit.currency);
  const leftLine =
    paid && left && visit.creditCents > 0
      ? `${t("tickets.credit.left", { place: visit.place, amount: m(Math.max(left.availableCents, 0)) })}${left.pendingCents > 0 ? ` · ${t("pay.row.pending", { amount: `+${m(left.pendingCents)}` })}` : ""}`
      : null;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {visit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <Text role="title">{visit.billCents == null && visit.tipCents === 0 && visit.creditCents === 0 ? t("tickets.visit.noBill") : visit.total}</Text>
      {/* The row's one status, word and colour, from the catalog (MESITA-5580). */}
      <View style={styles.status}><StatusBox status={visit.state} /></View>
      <View style={styles.placeRow}>
        {visit.photo ? <Image source={{ uri: visit.photo }} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
        <Text role="body" style={styles.words}>{visit.place}</Text>
      </View>
      <Text role="caption" tone="muted">{when(visit.paidAt ?? visit.openedAt ?? visit.billedAt)}</Text>
      {visit.stateNote ? <Text role="small" tone="muted">{visit.stateNote}</Text> : null}
      {ended ? (
        // NOT PAID: never "nothing was charged" on cash the guest may have handed over (MESITA-4524).
        <Text role="small" tone="muted">{visit.cashCents > 0 ? t("pay.guest.notConfirmed") : t("pay.guest.nothingPaid")}</Text>
      ) : null}
      {visit.bill ? (
        <Panel title={paid ? "Receipt" : t("tickets.visit.theBill")}>
          <Line label="Bill" value={visit.bill} />
          <Line label="Tip" value={tipValue} sub={visit.suggestedTip ? t("tickets.visit.waiterSuggested", { amount: visit.suggestedTip }) : null} />
          <Line label={t("tickets.visit.total")} value={visit.total} />
        </Panel>
      ) : null}
      {paid ? (
        <Panel title="Paid with">
          {visit.creditCents > 0 ? <Line label={t("pay.guest.paidCredits")} value={visit.credit} sub={t("tickets.visit.creditAt", { place: visit.place })} /> : null}
          {visit.cardCents > 0 ? <Line label={t("tickets.visit.partCard")} value={visit.card} /> : null}
          {visit.cashCents > 0 ? <Line label={t("pay.code.cashOrCard")} value={visit.cash} sub={t("pay.guest.paidWaiter")} /> : null}
          {visit.creditCents === 0 && visit.cardCents === 0 && visit.cashCents === 0 ? <Line label={t("tickets.visit.noMethod")} value="" /> : null}
          {/* HISTORY IS HISTORY (MESITA-5145): only a bill accepted before
              cashback went off still shows what it earned. */}
          {visit.back ? (
            <Line label={t("pay.guest.cashback", { when: readyWords(visit.back, now, t) })} value={`+${moneyLabel(visit.back.cents, visit.back.currency)}`} />
          ) : null}
          {leftLine ? <Text role="small" tone="muted">{leftLine}</Text> : null}
          {visit.verified ? (
            <Line
              icon={<Icon name="pen-line" size={16} />}
              label={t("pay.guest.confirmedByStaff")}
              value={<Icon name="circle-check" size={20} color={colors.good} />}
            />
          ) : null}
        </Panel>
      ) : null}
      {/* WHAT PREPAY WOULD HAVE SAVED (MESITA-4878): every number the server's. */}
      {paid && visit.prepayTip && PREPAY_NAME[visit.prepayTip.voucher] && visit.placeId ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/place/[id]/offers", params: { id: visit.placeId! } })}
          style={styles.prepay}
        >
          <View style={styles.words}>
            <Text role="strong">{t("pay.guest.prepaySaved", { amount: m(visit.prepayTip.savingCents) })}</Text>
            <Text role="small">
              {t("pay.guest.prepayDeal", { name: PREPAY_NAME[visit.prepayTip.voucher], price: m(visit.prepayTip.priceCents), credit: m(visit.prepayTip.creditCents) })}
            </Text>
          </View>
          <Icon name="chevron-right" size={20} />
        </Pressable>
      ) : null}
      <Panel title={t("tickets.gift.details")}>
        {visit.bill && typedBy ? <Line label={t("tickets.visit.typedBy")} value={typedBy} /> : null}
        {visit.ticket ? <Line label="Ticket" value={`#${visit.ticket}`} /> : null}
        <Line label={t("tickets.visit.number")} value={visit.id.slice(0, 8).toUpperCase()} />
      </Panel>
      {/* A ticket that did not pay is done: a new one, the QR again (MESITA-4524). */}
      {ended && visit.placeId ? (
        <Pressable accessibilityRole="button" onPress={() => router.replace({ pathname: "/pay/code", params: { placeId: visit.placeId! } })} style={styles.action}>
          <Text role="label" tone="onInk">New ticket</Text>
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
  centered: { alignItems: "center", justifyContent: "center", gap: space.md, padding: space.lg },
  center: { textAlign: "center" },
  page: { padding: space.lg, gap: space.md },
  status: { flexDirection: "row" },
  placeRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  photo: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.fill },
  panel: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.sm },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
  words: { flex: 1, gap: 2 },
  prepay: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius["2xl"], backgroundColor: colors.bonusLow },
  action: { minHeight: 48, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});

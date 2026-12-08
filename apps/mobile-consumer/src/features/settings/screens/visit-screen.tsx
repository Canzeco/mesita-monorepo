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
import { colors, pressedStyle, radius, space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { CopyId } from "../components/copy-id";
import { readyIn } from "../gift";
import { getVisit, partState, VISIT_READ_MS, visitPhase, visitTimeline, type Visit } from "../visit";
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

/** One line; `state` is a part's word under its value (grey when `grey`),
 *  `onPress` makes it a link (a paid part's receipt), `trailing` sits after
 *  the value (a copy button). */
function Line({
  label,
  value,
  sub,
  icon,
  state,
  grey,
  onPress,
  trailing,
}: {
  label: string;
  value: ReactNode;
  sub?: string | null;
  icon?: ReactNode;
  state?: string | null;
  grey?: boolean;
  onPress?: () => void;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      {icon}
      <View style={styles.words}>
        <Text role="small">{label}</Text>
        {sub ? <Text role="caption" tone="muted">{sub}</Text> : null}
      </View>
      <View style={styles.value}>
        {typeof value === "string" ? <Text role="label">{onPress ? `${value} ›` : value}</Text> : value}
        {state ? <Text role="caption" tone={grey ? "muted" : "ink"}>{state}</Text> : null}
      </View>
      {trailing}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [styles.line, pressed && pressedStyle]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.line}>{body}</View>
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

/** A step that is done. */
const DONE = <Icon name="circle-check" size={16} color={colors.good} />;

/** Pay · Wait 1 hour · Get Cashback (the web's BackSteps, MESITA-4747;
 *  ported MESITA-6292): only a bill accepted before cashback went off still
 *  carries `back` (Mesita only processes prepayments since 2026-12-04). */
function BackSteps({ back, paid, now }: { back: NonNullable<Visit["back"]>; paid: string; now: number }) {
  const t = useT();
  const waiting = back.pending && back.availableAt != null && Date.parse(back.availableAt) > now;
  const amount = `+${moneyLabel(back.cents, back.currency)}`;
  return (
    <View style={styles.panel}>
      <Line icon={<Icon name="badge-dollar-sign" size={16} />} label="Pay" value={paid} trailing={DONE} />
      <Line
        icon={<Icon name="clock" size={16} />}
        label={t("tickets.visit.waitHour")}
        sub={waiting && back.availableAt ? t("tickets.gift.readyIn", { time: readyIn(back.availableAt, now) }) : null}
        value=""
        trailing={waiting ? null : DONE}
      />
      <Line
        icon={<Icon name="rotate-ccw" size={16} />}
        label="Get Cashback"
        value={<Text role="label" tone={waiting ? "ink" : "good"}>{amount}</Text>}
        trailing={waiting ? null : DONE}
      />
    </View>
  );
}

/** The timeline, its own box (the web's TimelinePanel). */
function TimelinePanel({ visit }: { visit: Visit }) {
  const t = useT();
  const events = visitTimeline(visit);
  if (events.length === 0) return null;
  return (
    <Panel title={t("tickets.credit.timeline")}>
      {events.map((e, i) => (
        <Line key={`${e.at}-${i}`} label={e.label} sub={when(e.at)} value={e.value ?? ""} />
      ))}
    </Panel>
  );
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
  // The read has no discount field: what the bill was, less what paid it.
  const discount = paid && visit.billCents != null ? Math.max(0, visit.billCents - (visit.creditCents + visit.cashBillCents + visit.cardBillCents)) : 0;
  // The newest part of each kind decides its method's state.
  const cardPart = visit.parts.filter((p) => p.part === "card").at(-1);
  const cashPart = visit.parts.filter((p) => p.part === "outside").at(-1);
  const cardState = partState(cardPart, visit.guestTyped, paid);
  // Cash with no part on a closed bill reads Not paid (an open bill never
  // reaches this page: Pay Bill's QR screen holds it).
  const cashState = cashPart ? partState(cashPart, visit.guestTyped, paid) : { words: "Not paid", grey: true };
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
      {/* HISTORY IS HISTORY (MESITA-5145): only a bill accepted before
          cashback went off still shows its three steps. */}
      {paid && visit.back ? <BackSteps back={visit.back} paid={visit.total} now={now} /> : null}
      {visit.bill ? (
        <Panel title={paid ? "Receipt" : t("tickets.visit.theBill")}>
          <Line label="Bill" value={visit.bill} />
          <Line label="Tip" value={tipValue} sub={visit.suggestedTip ? t("tickets.visit.waiterSuggested", { amount: visit.suggestedTip }) : null} />
          <Line label={t("tickets.visit.total")} value={m((visit.billCents ?? 0) + visit.tipCents)} />
          {/* THE RECEIPT ADDS UP (the web's MESITA-5215): a bill the credits
              settled for less wears what came off, then what was paid. */}
          {discount > 0 ? (
            <>
              <Line label={t("tickets.visit.discount")} value={`−${m(discount)}`} />
              <Line label={t("tickets.visit.youPaid")} value={visit.total} />
            </>
          ) : null}
        </Panel>
      ) : null}
      {paid ? (
        <Panel title="Paid with">
          {visit.creditCents > 0 ? <Line label={t("pay.guest.paidCredits")} value={visit.credit} sub={t("tickets.visit.creditAt", { place: visit.place })} /> : null}
          {/* Each method's state when it is not simply Paid; a paid part
              opens its receipt (the web's VisitSummary, MESITA-6292). */}
          {visit.cardCents > 0 || cardPart ? (
            <Line
              label={t("tickets.visit.partCard")}
              value={visit.card}
              sub={t("tickets.visit.billPlusTip", { bill: m(visit.cardBillCents), tip: m(visit.cardTipCents) })}
              state={cardState.words}
              grey={cardState.grey}
              onPress={cardPart?.paidAt ? () => router.push({ pathname: "/pay/receipt", params: { id: cardPart.id } }) : undefined}
            />
          ) : null}
          {visit.cashCents > 0 || cashPart ? (
            <Line
              label={t("pay.code.cashOrCard")}
              value={visit.cash}
              sub={t("tickets.visit.billPlusTipWaiter", { bill: m(visit.cashBillCents), tip: m(visit.cashTipCents) })}
              state={cashState.words}
              grey={cashState.grey}
              onPress={cashPart?.paidAt ? () => router.push({ pathname: "/pay/receipt", params: { id: cashPart.id } }) : undefined}
            />
          ) : null}
          {visit.creditCents === 0 && visit.cardCents === 0 && visit.cashCents === 0 && !cardPart && !cashPart ? <Line label={t("tickets.visit.noMethod")} value="" /> : null}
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
        <Line
          label={t("tickets.visit.number")}
          value={visit.id.slice(0, 8).toUpperCase()}
          trailing={<CopyId id={visit.id} label={t("tickets.visit.copyNumber")} />}
        />
      </Panel>
      {/* The split panel is not drawn: consumer-bill-get's `tab.table` is
          always null since split bills went (MESITA-5456). */}
      <TimelinePanel visit={visit} />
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
  value: { alignItems: "flex-end", gap: 2 },
  prepay: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius["2xl"], backgroundColor: colors.bonusLow },
  action: { minHeight: 48, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";

import { CopyId } from "@/components/copy-id";
import { Happened } from "@/components/happened";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { toWallet, walletQuery } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { sayCopied } from "@/lib/copied";
import { useT } from "@/lib/i18n/useT";
import { stepsOf } from "@/lib/steps";
import { colors, pressedStyle, radius, space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading } from "../components/ticket-frame";
import { getVisit, partState, VISIT_READ_MS, visitEvents, visitPhase, type VisitPart } from "../visit";

/** Product names: English in every language (MESITA-5821). */
const PREPAY_NAME: Record<string, string> = {
  voucher_200: "Small Bonus",
  voucher_1000: "Medium Bonus",
  voucher_5000: "Big Bonus",
  voucher_welcome: "Welcome Bonus",
};

/** Past this long in Confirming the guest may leave (the web's MESITA-4524). */
const CONFIRM_SLOW_MS = 20_000;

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
    if (phase !== "confirming") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);
  // A bill still open is the waiter's (MESITA-4823): Pay Bill's QR screen follows it.
  useEffect(() => {
    if (phase === "live" && visit) router.replace({ pathname: "/pay/code", params: { billId: visit.id } });
  }, [phase, visit, router]);

  const onBack = () => backToTickets(router, "visits");
  const bar = ["QR", t("pay.strip.bill"), t("pay.strip.payment"), t("pay.strip.receipt")];
  if (query.isPending) return <TicketLoading title="Visit" onBack={onBack} />;
  if (query.isError && !visit) return <TicketFailed title="Visit" error={query.error} onBack={onBack} onRetry={() => void query.refetch()} />;
  if (!visit) return <TicketGone title="Visit" icon="receipt" what={t("tickets.visit.loadFailed")} action={t("tickets.backToTickets")} onBack={onBack} />;
  if (phase === "live") return <TicketLoading title="Visit" onBack={onBack} />;
  if (phase === "confirming") {
    const slow = visit.updatedAt ? now - Date.parse(visit.updatedAt) > CONFIRM_SLOW_MS : false;
    return (
      <TicketPage title="Visit" line={visit.place} onBack={onBack} steps={stepsOf(bar, 3)} whole>
        <View style={styles.centered} accessibilityLiveRegion="polite">
          <Spinner />
          <Text role="title">Confirming…</Text>
          {slow ? <Text role="small" tone="muted" style={styles.center}>{t("pay.guest.slow")}</Text> : null}
        </View>
      </TicketPage>
    );
  }

  const paid = phase === "paid";
  const placeId = visit.placeId;
  const m = (cents: number) => moneyLabel(cents, visit.currency);
  // The read has no discount field: what the bill was, less what paid it.
  const discount = paid && visit.billCents != null ? Math.max(0, visit.billCents - (visit.creditCents + visit.cashBillCents + visit.cardBillCents)) : 0;
  // The newest part of each kind decides its method's state.
  const cardPart = visit.parts.filter((p) => p.part === "card").at(-1);
  const cashPart = visit.parts.filter((p) => p.part === "outside").at(-1);
  // Cash with no part on a closed bill reads Not paid (an open bill never
  // reaches this page: Pay Bill's QR screen holds it).
  const cashState = cashPart ? partState(cashPart, visit.guestTyped, paid).words : "Not paid";
  const cardState = partState(cardPart, visit.guestTyped, paid).words;
  const receipt = (part: VisitPart | undefined) => (part?.paidAt ? () => router.push({ pathname: "/pay/receipt", params: { id: part.id } }) : null);
  const words = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || null;
  const empty = visit.billCents == null && visit.tipCents === 0 && visit.creditCents === 0;
  const whole = visit.billCents == null ? visit.total : m(visit.billCents + visit.tipCents);
  const facts: TicketFact[] = [
    ...(visit.bill
      ? [
          { label: t("pay.strip.bill"), value: visit.bill },
          {
            label: "Tip",
            value: visit.tipCents > 0 ? visit.tip : t("tickets.visit.noTip"),
            sub: visit.suggestedTip ? t("tickets.visit.waiterSuggested", { amount: visit.suggestedTip }) : null,
          },
        ]
      : []),
    // THE RECEIPT ADDS UP (the web's MESITA-5215): a bill the credits settled
    // for less wears what came off, then what was paid.
    ...(discount > 0
      ? [
          { label: t("tickets.visit.discount"), value: `−${m(discount)}` },
          { label: t("tickets.visit.youPaid"), value: visit.total },
        ]
      : []),
    ...(paid && visit.creditCents > 0 ? [{ label: t("tickets.look.yourCredits"), value: visit.credit, strong: true }] : []),
    ...(paid && (visit.cardCents > 0 || cardPart)
      ? [
          {
            // The card Stripe charged, once the server names it (MESITA-6798).
            label: cardPart?.paidWith ?? t("tickets.visit.partCard"),
            value: visit.card,
            strong: true,
            sub: words(t("tickets.visit.billPlusTip", { bill: m(visit.cardBillCents), tip: m(visit.cardTipCents) }), cardState),
            onPress: receipt(cardPart),
          },
        ]
      : []),
    ...(paid && (visit.cashCents > 0 || cashPart)
      ? [
          {
            label: t("pay.code.cashOrCard"),
            value: visit.cash,
            strong: true,
            sub: words(t("tickets.visit.billPlusTipWaiter", { bill: m(visit.cashBillCents), tip: m(visit.cashTipCents) }), cashState),
            onPress: receipt(cashPart),
          },
        ]
      : []),
    ...(paid && left && visit.creditCents > 0
      ? [
          {
            label: t("tickets.look.creditsHere"),
            value: m(Math.max(left.availableCents, 0)),
            sub: left.pendingCents > 0 ? t("pay.row.pending", { amount: `+${m(left.pendingCents)}` }) : null,
          },
        ]
      : []),
    ...(visit.ticket ? [{ label: "Ticket", value: `#${visit.ticket}` }] : []),
    { label: t("tickets.visit.number"), value: visit.id.slice(0, 8).toUpperCase(), trailing: <CopyId id={visit.id} label={t("tickets.visit.copyNumber")} onDone={sayCopied} /> },
  ];
  const lines = paid
    ? [visit.creditCents > 0 ? t("tickets.look.creditsCame", { amount: visit.credit }) : null, visit.stateNote]
    : // NOT PAID: never "nothing was paid" on cash the guest may have handed over (MESITA-4524).
      [visit.cashCents > 0 ? t("pay.guest.notConfirmed") : (visit.stateNote ?? t("pay.guest.nothingPaid"))];
  const tip = paid && placeId && visit.prepayTip && PREPAY_NAME[visit.prepayTip.voucher] ? visit.prepayTip : null;
  const buttons: FootButton[] = paid
    ? [
        ...(placeId ? [{ label: t("tickets.look.buyMore"), onPress: () => router.push({ pathname: "/place/[id]/offers" as const, params: { id: placeId } }) }] : []),
        { label: t("tickets.look.getHelp"), kind: "line" as const, onPress: () => router.push("/me/contact") },
      ]
    : // A ticket that did not pay is done: a new one, the QR again (MESITA-4524).
      placeId
      ? [{ label: t("pay.bill.newQr"), onPress: () => router.replace({ pathname: "/pay/code", params: { placeId } }) }]
      : [];
  return (
    <TicketPage
      title="Visit"
      line={visit.place}
      onBack={onBack}
      steps={paid ? stepsOf(bar, 4) : stepsOf([...bar.slice(0, visit.bill ? 2 : 1), visit.state.label], visit.bill ? 3 : 2)}
      links={placeId ? [{ label: t("tickets.look.openPlace"), onPress: () => router.push({ pathname: "/place/[id]", params: { id: placeId } }) }] : []}
      buttons={buttons}
    >
      {visit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={visit.state} big={empty ? t("tickets.visit.noBill") : whole} lines={lines.filter((line): line is string => !!line)} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={visitEvents(visit)} />
      {/* WHAT PREPAY WOULD HAVE SAVED (MESITA-4878): every number the server's. */}
      {tip && placeId ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/place/[id]/offers", params: { id: placeId } })} style={({ pressed }) => [styles.prepay, pressed && pressedStyle]}>
          <View style={styles.words}>
            <Text role="strong">{t("pay.guest.prepaySaved", { amount: m(tip.savingCents) })}</Text>
            <Text role="small">{t("pay.guest.prepayDeal", { name: PREPAY_NAME[tip.voucher], price: m(tip.priceCents), credit: m(tip.creditCents) })}</Text>
          </View>
          <Icon name="chevron-right" size={20} />
        </Pressable>
      ) : null}
    </TicketPage>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.lg },
  center: { textAlign: "center" },
  words: { flex: 1, gap: 2 },
  prepay: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.sm, backgroundColor: colors.bonusLow },
});

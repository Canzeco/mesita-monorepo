import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";

import { Happened } from "@/components/happened";
import { Spinner } from "@/components/spinner";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useCapabilities } from "@/features/auth";
import { placePath } from "@/lib/app-features";
import { copy } from "@/lib/copied";
import { useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";
import { space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading, TicketNumber } from "../components/ticket-frame";
import { getVisit, partState, timeLeft, VISIT_READ_MS, visitEvents, visitPhase, type VisitPart } from "../visit";

/** Past this long in Confirming the guest may leave (the web's MESITA-4524). */
const CONFIRM_SLOW_MS = 20_000;

/** One visit, the bill read by its id:
 *  a visit with no bill yet opens Pay Bill's QR screen;
 *  an open bill says what is left to pay and opens there; while the waiter's Confirm runs it reads every 2 s and says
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
      return v && active && ["live", "confirming"].includes(visitPhase({ statusKey: v.state.key, signing: v.signing })) ? VISIT_READ_MS : false;
    },
  });
  const visit = query.data ?? null;
  // MESITA-7724: Payments off, an open bill still opens; nothing new starts.
  const paymentsOn = useCapabilities().payments;
  const phase = visit ? visitPhase({ statusKey: visit.state.key, signing: visit.signing }) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== "confirming" && phase !== "live") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);
  // Scanned with no bill yet: Pay Bill's QR screen follows it (MESITA-4823).
  const unbilled = phase === "live" && visit?.billCents == null;
  useEffect(() => {
    if (unbilled && visit) router.replace({ pathname: "/pay/code", params: { billId: visit.id } });
  }, [unbilled, visit, router]);

  const onBack = () => backToTickets(router, "visits");
  if (query.isPending) return <TicketLoading title={t("app.label.visit")} onBack={onBack} />;
  if (query.isError && !visit) return <TicketFailed title={t("app.label.visit")} error={query.error} onBack={onBack} onRetry={() => void query.refetch()} />;
  if (!visit) return <TicketGone title={t("app.label.visit")} icon="receipt" what={t("tickets.visit.loadFailed")} action={t("tickets.backToTickets")} onBack={onBack} />;
  if (unbilled) return <TicketLoading title={t("app.label.visit")} onBack={onBack} />;
  if (phase === "confirming") {
    const slow = visit.updatedAt ? now - Date.parse(visit.updatedAt) > CONFIRM_SLOW_MS : false;
    return (
      <TicketPage title={t("app.label.visit")} line={visit.place} onBack={onBack} progress={ticketProgress("visit", visit.state.key)} whole>
        <View style={styles.centered} accessibilityLiveRegion="polite">
          <Spinner />
          <Text role="title">{t("tickets.label.confirming")}</Text>
          {slow ? <Text role="small" tone="muted" style={styles.center}>{t("pay.guest.slow")}</Text> : null}
        </View>
      </TicketPage>
    );
  }

  const paid = phase === "paid";
  const live = phase === "live";
  const placeId = visit.placeId;
  const m = (cents: number) => moneyLabel(cents, visit.currency);
  // The read has no discount field: what the bill was, less what paid it.
  const discount = paid && visit.billCents != null ? Math.max(0, visit.billCents - (visit.creditCents + visit.cashBillCents + visit.cardBillCents)) : 0;
  // The newest part of each kind decides its method's state.
  const cardPart = visit.parts.filter((p) => p.part === "card").at(-1);
  const cashPart = visit.parts.filter((p) => p.part === "outside").at(-1);
  const cardRef = visit.parts.filter((p) => p.part === "card" && p.paidAt && p.paymentRef).at(-1)?.paymentRef ?? null;
  const receipt = (part: VisitPart | undefined) => (part?.paidAt ? () => router.push({ pathname: "/tickets/receipt", params: { id: part.id } }) : null);
  const empty = visit.billCents == null && visit.tipCents === 0 && visit.creditCents === 0;
  const wholeCents = visit.billCents == null ? visit.totalCents : visit.billCents + visit.tipCents;
  const tipPct = visit.billCents ? Math.round((visit.tipCents / visit.billCents) * 100) : 0;
  const bill: TicketFact[] = visit.bill
    ? [
        { label: t("pay.strip.bill"), value: visit.bill },
        visit.tipCents > 0
          ? { label: t("tickets.visit.tipPct", { pct: `${tipPct}%` }), value: visit.tip }
          : { label: t("tickets.label.tip"), value: t("tickets.visit.noTip") },
      ]
    : [];
  const facts: TicketFact[] = live
    ? [
        ...bill,
        ...(visit.creditCents > 0 ? [{ label: t("tickets.look.yourCredits"), value: `−${visit.credit}` }] : []),
        { label: t("pay.bill.youPay"), value: m(wholeCents - visit.creditCents), strong: true },
      ]
    : paid
      ? [
          ...bill,
          // THE RECEIPT ADDS UP (MESITA-5215): a bill the credits settled for
          // less wears what came off.
          ...(discount > 0 ? [{ label: t("tickets.visit.discount"), value: `−${m(discount)}` }] : []),
          ...(visit.creditCents > 0 ? [{ label: t("tickets.look.yourCredits"), value: visit.credit }] : []),
          ...(visit.cardCents > 0 || cardPart
            ? [
                {
                  // The card Stripe charged, once the server names it (MESITA-6798).
                  label: cardPart?.paidWith ?? t("tickets.visit.partCard"),
                  value: visit.card,
                  sub: partState(cardPart, visit.guestTyped, true).words,
                  onPress: receipt(cardPart),
                },
              ]
            : []),
          ...(visit.cashCents > 0 || cashPart
            ? [{ label: t("pay.code.cashOrCard"), value: visit.cash, sub: cashPart ? partState(cashPart, visit.guestTyped, true).words : null, onPress: receipt(cashPart) }]
            : []),
          // MESITA-8051: who the card paid and Stripe's reference of that
          // payment, so the guest asks the place for the invoice. The credits
          // were paid for on their own voucher tickets.
          ...(cardRef
            ? [
                { label: t("tickets.look.paidTo"), value: visit.place },
                { label: t("tickets.look.reference"), value: cardRef, oneLine: true, onPress: () => copy(cardRef), spoken: t("tickets.look.copyReference") },
              ]
            : []),
        ]
      : visit.bill
        ? [
            ...(visit.creditCents > 0 ? [{ label: t("tickets.look.yourCredits"), value: t("tickets.look.allBack", { amount: visit.credit }) }] : []),
            { label: t("pay.code.cashOrCard"), value: t("tickets.look.nothingRecorded") },
          ]
        : [];
  const clock = live ? timeLeft(visit.expiresAt, now) : null;
  const lines = live
    ? [t("tickets.visit.billOpen"), clock ? t("tickets.visit.timeLeft", { time: clock }) : null]
    : paid
      ? [visit.creditCents > 0 ? t("tickets.look.creditsCame", { amount: visit.credit }) : t("tickets.label.paid"), visit.stateNote]
      : // NOT PAID: never "nothing was paid" on cash the guest may have handed over (MESITA-4524).
        [visit.cashCents > 0 ? t("pay.guest.notConfirmed") : (visit.stateNote?.replace(". ", ".\n") ?? `${t("pay.guest.nothingPaid")}.`)];
  const buttons: FootButton[] = live
    ? [{ label: t("tickets.visit.openBill"), onPress: () => router.push({ pathname: "/pay/code", params: { billId: visit.id } }) }]
    : paid
      ? [
          ...(placeId && paymentsOn ? [{ label: t("tickets.look.buyMore"), onPress: () => router.push({ pathname: "/place/[id]/offers" as const, params: { id: placeId } }) }] : []),
          { label: t("tickets.look.getHelp"), kind: "line" as const, onPress: () => router.push("/me/contact") },
        ]
      : // A ticket that did not pay is done: a new one, the QR again (MESITA-4524).
        placeId && paymentsOn
        ? [{ label: t("pay.bill.newQr"), onPress: () => router.replace({ pathname: "/pay/code", params: { placeId } }) }]
        : [];
  return (
    <TicketPage
      title={t("app.label.visit")}
      progress={ticketProgress("visit", visit.state.key)}
      line={visit.place}
      onBack={onBack}
      onLine={placeId ? () => router.push(placePath(placeId) as Href) : null}
      buttons={buttons}
      // Never on an open bill: it can still be paid with them.
      links={live ? [] : [{ label: t("me.feedback.creditsLink"), onPress: () => router.push({ pathname: "/tickets/report", params: { type: "visit", id: visit.id } }) }]}
    >
      {visit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={visit.state} big={empty ? t("tickets.visit.noBill") : m(wholeCents)} lines={lines.filter((line): line is string => !!line)} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={visitEvents(visit)} />
      {visit.ticket ? <Text role="caption" tone="muted" style={styles.number}>{t("tickets.label.ticket", { ticket: visit.ticket })}</Text> : null}
      <TicketNumber id={visit.id} label={t("tickets.visit.number")} spoken={t("tickets.visit.copyNumber")} />
    </TicketPage>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.lg },
  center: { textAlign: "center" },
  number: { paddingHorizontal: space.lg },
});

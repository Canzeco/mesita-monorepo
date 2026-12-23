import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Happened } from "@/components/happened";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { useCapabilities } from "@/features/auth";
import { SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { checkoutLines } from "@/generated/shared/lib/credits-help";
import { useLocale, useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";
import { space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading, TicketNumber } from "../components/ticket-frame";
import { creditFrom, type Credit } from "../credit";

/** THE VOUCHER TICKET (the Pay canvas, MESITA-6794): what was paid, its bonus
 *  and, if it happened, its refund, on one page with the next thing to do. A
 *  line of credit that is no voucher (cashback, a story) is the same ticket
 *  with no steps. */
function Body({ credit, onBack }: { credit: Credit; onBack: () => void }) {
  const t = useT();
  const router = useRouter();
  const locale = useLocale();
  const { kind, placeId } = credit;
  // MESITA-7724: Payments off, the ticket is only read.
  const paymentsOn = useCapabilities().payments;
  const payBill: FootButton[] = paymentsOn && credit.canPay ? [{ label: t("pay.payBill"), onPress: () => router.push({ pathname: "/pay/code", params: { placeId } }) }] : [];
  const gift: FootButton[] = paymentsOn && credit.canGift
    ? [{ label: t("tickets.look.giftCredits"), kind: "line", onPress: () => router.push({ pathname: "/wallet/place/[id]/send", params: { id: placeId } }) }]
    : [];
  const buy = (label: string): FootButton[] =>
    paymentsOn && credit.placeLinkId ? [{ label, onPress: () => router.push({ pathname: "/place/[id]/offers", params: { id: placeId } }) }] : [];
  const buttons: FootButton[] = {
    processing: [{ label: t("pay.bill.done"), kind: "line" as const, onPress: onBack }],
    ready: [...payBill, ...gift],
    failed: buy(t("tickets.look.tryAgain")),
    disputed: [{ label: t("tickets.look.getHelp"), kind: "line" as const, onPress: () => router.push("/me/contact") }],
    refunded: buy(t("tickets.look.buyAgain")),
    line: [...payBill, ...gift],
  }[kind];
  const { purchaseId } = credit;
  const links =
    purchaseId && kind === "ready"
      ? [{ label: t("me.feedback.creditsLink"), onPress: () => router.push({ pathname: "/tickets/report", params: { type: "voucher", id: purchaseId } }) }]
      : [];
  const legal = credit.legal ? checkoutLines(credit.legal.copy, locale) : null;
  return (
    <TicketPage title={credit.title} progress={ticketProgress("voucher", credit.state?.key)} line={credit.place} onBack={onBack} buttons={buttons} links={links} onLine={credit.placeLinkId ? () => router.push({ pathname: "/place/[id]", params: { id: placeId } }) : null}>
      {credit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={credit.state} big={credit.big} lines={credit.lines} facts={credit.facts} />
      <Happened title={t("tickets.look.happened")} events={credit.events} />
      {legal ? (
        <View testID="credit-legal" style={{ paddingHorizontal: space.lg }}>
          <Text role="caption" tone="muted">{legal.noRefund}</Text>
          <Text role="caption" tone="muted">{legal.invoice}</Text>
        </View>
      ) : null}
      {credit.purchaseId ? <TicketNumber id={credit.purchaseId} label={t("tickets.credit.number")} spoken={t("tickets.credit.copyNumber")} /> : null}
    </TicketPage>
  );
}

/** One credit ticket. While the bank is still confirming the purchase the
 *  page reads again, so it turns Paid by itself. */
export function CreditScreen({ placeId, entryKey }: { placeId: string; entryKey: string }) {
  const t = useT();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const onBack = () => backToTickets(router, "vouchers");
  const focused = useIsFocused();
  const query = useQuery({
    ...walletQuery((read) => creditFrom(read, placeId, entryKey, now)),
    enabled: entryKey.length > 0,
    refetchInterval: (q) => (focused && q.state.data && creditFrom(q.state.data, placeId, entryKey, now)?.kind === "processing" ? SETTLING_READ_MS : false),
  });
  const { refetch } = query;
  // A gift line whose gift the read holds is that gift's page (the web's
  // CreditEntry, MESITA-4066): the ticket forwards there, in its place.
  const giftId = query.data?.giftId ?? null;
  useEffect(() => {
    if (giftId) router.replace({ pathname: "/tickets/gift", params: { id: giftId } });
  }, [giftId, router]);
  if (entryKey && (query.isPending || giftId)) return <TicketLoading title={t("tickets.label.voucher")} onBack={onBack} />;
  if (query.isError && !query.data) {
    return <TicketFailed title={t("tickets.label.voucher")} what={t("tickets.credit.loadFailed")} error={query.error} onBack={onBack} onRetry={() => void refetch()} />;
  }
  if (!query.data) {
    return <TicketGone title={t("tickets.label.voucher")} icon="percent" what={t("tickets.credit.gone")} line={t("tickets.moved")} action={t("tickets.backToTickets")} onBack={onBack} />;
  }
  return <Body credit={query.data} onBack={onBack} />;
}

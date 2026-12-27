import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused, useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Happened } from "@/components/happened";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { useCapabilities, useSession } from "@/features/auth";
import { checkPayment, heldBuyOf, PAY_UNKNOWN, payTruthView } from "@/features/pay";
import { SETTLING_READ_MS, WALLET_KEY, walletQuery } from "@/features/wallet";
import { checkoutLines } from "@/generated/shared/lib/credits-help";
import { placePath } from "@/lib/app-features";
import { copy } from "@/lib/copied";
import { useLocale, useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";
import { space } from "@/theme";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading, TicketNumber } from "../components/ticket-frame";
import { creditFrom, type Credit } from "../credit";

/** THE VOUCHER TICKET (the Pay canvas, MESITA-6794): what was paid, its bonus
 *  and, if it happened, its refund, on one page with the next thing to do. A
 *  line of credit that is no voucher (cashback, a story) is the same ticket
 *  with no steps.
 *
 *  A PURCHASE WITH NO CREDIT YET SAYS WHAT IS TRUE (MESITA-7728). Processing
 *  or Failed, the server is asked what happened to the money (a read that
 *  writes nothing) and the ticket says it: charged and confirmed, charged and
 *  not confirmed yet, not charged, or "Mesita is checking". This is where a
 *  guest who closed the app, or whose Payments was switched off mid-purchase,
 *  finds the same truth. Whether anything may be bought or finished is the
 *  server's answer, never the switch this phone remembers; while the money's
 *  fate is not "not charged" the ticket has no button that pays. */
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
  // MESITA-7728: the server's word on this purchase's money.
  const client = useQueryClient();
  const focused = useIsFocused();
  const { guestId } = useSession();
  const asked = (kind === "processing" || kind === "failed") && credit.purchaseId ? credit.purchaseId : null;
  const check = useQuery({
    queryKey: ["pay-check", asked],
    queryFn: ({ signal }) => checkPayment(asked ?? "", signal),
    enabled: asked !== null,
    retry: false,
    refetchInterval: (q) => (focused && (q.state.status === "error" || (q.state.data && payTruthView(q.state.data, false).watch)) ? SETTLING_READ_MS : false),
  });
  // A read that failed is "Mesita is checking", never a guess.
  const answer = asked === null ? null : (check.data ?? (check.isError ? PAY_UNKNOWN : null));
  const heldBuy = asked ? heldBuyOf(asked, guestId) : null;
  // MESITA-7791: held with no card (a wallet, a resumed twin), it is only checked.
  const said = answer ? payTruthView(answer, heldBuy !== null && heldBuy.cardId !== null) : null;
  // Confirmed while the ticket still reads Processing: the wallet is read again.
  const confirmed = answer?.truth === "confirmed" && kind === "processing";
  useEffect(() => {
    if (confirmed) void client.invalidateQueries({ queryKey: WALLET_KEY });
  }, [client, confirmed]);
  const finish: FootButton[] =
    said?.next === "finish" && heldBuy
      ? [{ label: t("pay.truth.finish"), onPress: () => router.push({ pathname: "/wallet/place/[id]/buy", params: { id: heldBuy.placeId, voucher: heldBuy.voucher, qty: String(heldBuy.qty), name: heldBuy.name } }) }]
      : [];
  const again: FootButton[] = said?.next === "check_again" ? [{ label: t("pay.truth.checkAgain"), kind: "line" as const, onPress: () => void check.refetch() }] : [];
  const buttons: FootButton[] = {
    processing: [...finish, ...again, { label: t("pay.bill.done"), kind: "line" as const, onPress: onBack }],
    ready: [...payBill, ...gift],
    // Try again only when the server says another purchase may start.
    failed: said?.next === "buy_again" && credit.placeLinkId ? [{ label: t("tickets.look.tryAgain"), onPress: () => router.push({ pathname: "/place/[id]/offers", params: { id: placeId } }) }] : [],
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
    <TicketPage title={credit.title} progress={ticketProgress("voucher", credit.state?.key)} line={credit.place} onBack={onBack} buttons={buttons} links={links} onLine={credit.placeLinkId ? () => router.push(placePath(placeId) as Href) : null}>
      {credit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={credit.state} big={credit.big} lines={credit.lines} facts={credit.facts.map(({ copy: copies, ...fact }) => (copies ? { ...fact, onPress: () => copy(fact.value), spoken: t("tickets.look.copyReference") } : fact))} />
      {asked === null ? null : said ? (
        <View testID={`pay-truth-${answer?.truth ?? ""}`} accessibilityRole="alert" style={{ paddingHorizontal: space.lg, gap: space.xs }}>
          <Text role="strong">{t(said.title)}</Text>
          <Text role="small">{t(said.line)}</Text>
        </View>
      ) : (
        <View style={{ paddingHorizontal: space.lg }}>
          <Text role="small" tone="muted">{t("pay.truth.checking")}</Text>
        </View>
      )}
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
  // A gift line whose gift the read holds is that gift's page
  // (MESITA-4066): the ticket forwards there, in its place.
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

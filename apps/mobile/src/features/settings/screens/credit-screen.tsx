import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { CopyId } from "@/components/copy-id";
import { Happened } from "@/components/happened";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage, type TicketLink } from "@/components/ticket-page";
import { SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { checkoutLines } from "@/generated/shared/lib/credits-help";
import { sayCopied } from "@/lib/copied";
import { useLocale, useT } from "@/lib/i18n/useT";
import { stepsOf } from "@/lib/steps";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading } from "../components/ticket-frame";
import { creditFrom, type Credit } from "../credit";

/** THE VOUCHER TICKET (the Pay canvas, MESITA-6794): what was paid, its bonus
 *  and, if it happened, its refund, on one page with the next thing to do. A
 *  line of credit that is no voucher (cashback, a story) is the same ticket
 *  with no steps. */
function Body({ credit, onBack }: { credit: Credit; onBack: () => void }) {
  const t = useT();
  const router = useRouter();
  const locale = useLocale();
  const { here, kind, placeId } = credit;
  const loyaltyCard = () => router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } });
  const payBill: FootButton[] = credit.canPay ? [{ label: t("pay.payBill"), onPress: () => router.push({ pathname: "/pay/code", params: { placeId } }) }] : [];
  const gift: FootButton[] = credit.canGift
    ? [{ label: t("tickets.look.giftCredits"), kind: "line", onPress: () => router.push({ pathname: "/wallet/place/[id]/send", params: { id: placeId } }) }]
    : [];
  const buy = (label: string): FootButton[] =>
    credit.placeLinkId ? [{ label, onPress: () => router.push({ pathname: "/place/[id]/offers", params: { id: placeId } }) }] : [];
  const buttons: FootButton[] = {
    processing: [{ label: t("pay.bill.done"), onPress: onBack }],
    ready: [...payBill, ...gift],
    failed: buy(t("tickets.look.tryAgain")),
    disputed: [{ label: t("tickets.look.getHelp"), onPress: () => router.push("/me/contact") }],
    refunded: buy(t("tickets.look.buyAgain")),
    line: [...payBill, ...gift],
  }[kind];
  const links: TicketLink[] = [
    ...(credit.placeLinkId ? [{ label: t("tickets.look.openPlace"), onPress: () => router.push({ pathname: "/place/[id]", params: { id: placeId } }) }] : []),
  ];
  const facts: TicketFact[] = [
    ...credit.facts,
    ...(here
      ? [
          {
            label: t("tickets.look.creditsHere"),
            value: here.spendable,
            sub:
              [
                here.available ? `${t("tickets.credit.available")} ${here.available}` : null,
                here.pending ? t("pay.row.pending", { amount: `+${here.pending}` }) : null,
              ]
                .filter(Boolean)
                .join(" · ") || null,
            onPress: loyaltyCard,
          },
        ]
      : []),
    ...(credit.purchaseId
      ? [
          {
            label: t("tickets.credit.number"),
            value: credit.purchaseId.slice(0, 8).toUpperCase(),
            trailing: <CopyId id={credit.purchaseId} label={t("tickets.credit.copyNumber")} onDone={sayCopied} />,
          },
        ]
      : []),
  ];
  const legal = credit.legal ? checkoutLines(credit.legal.copy, locale) : null;
  return (
    <TicketPage title={credit.title} line={credit.place} onBack={onBack} steps={credit.steps ? stepsOf(credit.steps.names, credit.steps.at) : null} links={links} buttons={buttons}>
      {credit.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={credit.state} big={credit.big} lines={credit.lines} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={credit.events} />
      {legal ? (
        <View testID="credit-legal">
          <Text role="caption" tone="muted">{legal.noRefund}</Text>
          <Text role="caption" tone="muted">{legal.invoice}</Text>
        </View>
      ) : null}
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
    if (giftId) router.replace({ pathname: "/me/gift", params: { id: giftId } });
  }, [giftId, router]);
  if (entryKey && (query.isPending || giftId)) return <TicketLoading title="Voucher" onBack={onBack} />;
  if (query.isError && !query.data) {
    return <TicketFailed title="Voucher" what={t("tickets.credit.loadFailed")} error={query.error} onBack={onBack} onRetry={() => void refetch()} />;
  }
  if (!query.data) {
    return <TicketGone title="Voucher" icon="percent" what={t("tickets.credit.gone")} line={t("tickets.moved")} action={t("tickets.backToTickets")} onBack={onBack} />;
  }
  return <Body credit={query.data} onBack={onBack} />;
}

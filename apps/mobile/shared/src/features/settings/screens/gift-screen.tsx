import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Share } from "react-native";

import { Happened } from "@/components/happened";
import type { FootButton } from "@/components/task-foot";
import { Text } from "@/components/text";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { getGiftLink, giftLink, toWallet, WALLET_KEY, walletQuery } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { copy } from "@/lib/copied";
import { EdgeError } from "@/lib/edge";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { ticketProgress } from "@/lib/ticket-progress";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading } from "../components/ticket-frame";
import { GIFT_REFUSAL, giftFrom, giftView, takeBackGift, type Gift } from "../gift";

/** THE GIFT TICKET (the Pay canvas, MESITA-6794): one page for the guest who
 *  sent it and for the friend who took it. While nobody took it, the sender
 *  sees its link: one tap copies it. */
function Body({ gift, onBack }: { gift: Gift; onBack: () => void }) {
  const t = useT();
  // MESITA-7700: no Reserve line while Reservations is off; Payments off, no
  // new gift and no Pay Bill, but the link and Take back stay (MESITA-7724).
  const { reservations: reservationsOn, payments: paymentsOn } = useCapabilities();
  const router = useRouter();
  const client = useQueryClient();
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState<"share" | "back" | null>(null);
  const wallet = useQuery(walletQuery(toWallet));
  const here = wallet.data?.cards.find((c) => c.placeId === gift.placeId) ?? null;
  const view = giftView(gift, now);
  // Null for a gift sent before links could be shown again (MESITA-4390).
  const key = useQuery({ queryKey: ["gift-link", gift.id], queryFn: () => getGiftLink(gift.id), enabled: view.next === "share", staleTime: Infinity });
  const link = key.data ? giftLink(key.data) : null;
  const amount = moneyLabel(gift.amountCents, gift.currency);
  const params = { placeId: gift.placeId };

  const share = async () => {
    setBusy("share");
    try {
      let url = link;
      if (!url) {
        const { data: token, error } = await key.refetch();
        if (error) throw error;
        if (!token) return toast(t("pay.send.linkGone"));
        url = giftLink(token);
      }
      await Share.share({ message: t("pay.send.message", { amount, place: gift.place, url: `https://${url}` }) });
    } catch {
      toast(t("pay.send.openFailed"));
    } finally {
      setBusy(null);
    }
  };
  const takeBack = () =>
    Alert.alert(t("tickets.gift.takeBackAmount", { amount }), t("tickets.gift.takeBackBody", { place: gift.place }), [
      { text: t("tickets.label.keepItOpen"), style: "cancel" },
      {
        text: t("tickets.label.takeItBack"),
        onPress: () => {
          setBusy("back");
          void takeBackGift(gift.id)
            .then((row) => toast(t("pay.send.backInBalance", { amount: moneyLabel(row.amountCents, row.currency) })))
            .catch((err: unknown) => toast(t(GIFT_REFUSAL[err instanceof EdgeError ? err.code : ""] ?? "pay.send.takeBackFailed")))
            .finally(() => {
              setBusy(null);
              void client.invalidateQueries({ queryKey: WALLET_KEY });
            });
        },
      },
    ]);

  const buttons: FootButton[] = {
    share: [
      { label: t("tickets.look.shareLink"), busy: busy === "share", disabled: busy === "back", onPress: () => void share() },
      { label: t("tickets.label.takeBack2"), kind: "line" as const, busy: busy === "back", disabled: busy === "share", onPress: takeBack },
    ],
    again: !paymentsOn ? [] : [
      gift.state.key === "received"
        ? { label: t("tickets.look.sendAnother"), kind: "line" as const, onPress: () => router.push("/wallet/send") }
        : { label: t("tickets.look.sendNewGift"), onPress: () => router.push("/wallet/send") },
    ],
    spend: [
      ...(paymentsOn && here && here.spendableCents > 0 ? [{ label: t("pay.payBill"), onPress: () => router.push({ pathname: "/pay/code" as const, params }) }] : []),
      ...(here?.gone || !reservationsOn ? [] : [{ label: t("bids.ticket.reserve"), kind: "line" as const, onPress: () => router.push({ pathname: "/reserve/[placeId]" as const, params }) }]),
    ],
    none: [],
  }[view.next];
  const card = paymentsOn && gift.placeId ? () => router.push({ pathname: "/wallet/place/[id]", params: { id: gift.placeId } }) : null;
  const facts: TicketFact[] = [
    ...view.facts,
    ...(link ? [{ label: t("tickets.look.link"), value: link, oneLine: true, spoken: t("tickets.look.copyLink"), onPress: () => copy(`https://${link}`) }] : []),
    ...(here && view.next === "spend" ? [{ label: t("tickets.look.creditsHere"), value: moneyLabel(here.spendableCents, here.currency), strong: true, onPress: card }] : []),
  ];
  return (
    <TicketPage title={t("app.label.gift")} progress={ticketProgress("gift", gift.state.key)} line={gift.place} onBack={onBack} onLine={gift.placeId && !here?.gone ? () => router.push({ pathname: "/place/[id]", params: { id: gift.placeId } }) : null} buttons={buttons}>
      {gift.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={gift.state} big={view.big} lines={view.lines} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={view.events} />
    </TicketPage>
  );
}

/** One gift, from the one wallet read. */
export function GiftScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const onBack = () => backToTickets(router, "gifts");
  const query = useQuery(walletQuery((read) => giftFrom(read, id)));
  if (query.isPending) return <TicketLoading title={t("app.label.gift")} onBack={onBack} />;
  if (query.isError && !query.data) return <TicketFailed title={t("app.label.gift")} error={query.error} onBack={onBack} onRetry={() => void query.refetch()} />;
  if (!query.data) return <TicketGone title={t("app.label.gift")} icon="gift" what={t("tickets.gift.goneDot")} action={t("tickets.backToTickets")} onBack={onBack} />;
  return <Body gift={query.data} onBack={onBack} />;
}

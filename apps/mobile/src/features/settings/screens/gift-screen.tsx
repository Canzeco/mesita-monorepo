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
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { stepsOf } from "@/lib/steps";
import { toast } from "@/lib/toast";

import { backToTickets } from "../back-to-tickets";
import { TicketFailed, TicketGone, TicketLoading } from "../components/ticket-frame";
import { GIFT_REFUSAL, giftFrom, giftView, takeBackGift, type Gift } from "../gift";

/** THE GIFT TICKET (the Pay canvas, MESITA-6794): one page for the guest who
 *  sent it and for the friend who took it. The link is asked for only when
 *  the guest shares it, and shows once it came. */
function Body({ gift, onBack }: { gift: Gift; onBack: () => void }) {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  const [now] = useState(() => Date.now());
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState<"share" | "back" | null>(null);
  const wallet = useQuery(walletQuery(toWallet));
  const here = wallet.data?.cards.find((c) => c.placeId === gift.placeId) ?? null;
  const view = giftView(gift, now);
  const amount = moneyLabel(gift.amountCents, gift.currency);
  const params = { placeId: gift.placeId };

  const share = async () => {
    setBusy("share");
    try {
      let url = link;
      if (!url) {
        const token = await getGiftLink(gift.id);
        if (!token) return toast(t("pay.send.linkGone"));
        url = giftLink(token);
        setLink(url);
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
      { text: "Keep it open", style: "cancel" },
      {
        text: "Take it back",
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
      { label: "Take back", kind: "line" as const, busy: busy === "back", disabled: busy === "share", onPress: takeBack },
    ],
    again: [{ label: t(gift.state.key === "received" ? "tickets.look.sendAnother" : "tickets.look.sendNewGift"), onPress: () => router.push("/wallet/send") }],
    spend: [
      ...(here && here.spendableCents > 0 ? [{ label: t("pay.payBill"), onPress: () => router.push({ pathname: "/pay/code" as const, params }) }] : []),
      ...(here?.gone ? [] : [{ label: t("bids.ticket.reserve"), kind: "line" as const, onPress: () => router.push({ pathname: "/reserve/[placeId]" as const, params }) }]),
    ],
    none: [],
  }[view.next];
  const card = gift.placeId ? () => router.push({ pathname: "/wallet/place/[id]", params: { id: gift.placeId } }) : null;
  const facts: TicketFact[] = [
    ...view.facts,
    ...(link ? [{ label: t("tickets.look.link"), value: link }] : []),
    ...(here ? [{ label: t("tickets.look.creditsHere"), value: moneyLabel(here.spendableCents, here.currency), strong: view.next === "spend", onPress: card }] : []),
  ];
  return (
    <TicketPage title="Gift" line={gift.place} onBack={onBack} steps={stepsOf(view.steps.names, view.steps.at)} buttons={buttons}>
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
  if (query.isPending) return <TicketLoading title="Gift" onBack={onBack} />;
  if (query.isError && !query.data) return <TicketFailed title="Gift" error={query.error} onBack={onBack} onRetry={() => void query.refetch()} />;
  if (!query.data) return <TicketGone title="Gift" icon="gift" what={t("tickets.gift.goneDot")} action={t("tickets.backToTickets")} onBack={onBack} />;
  return <Body gift={query.data} onBack={onBack} />;
}

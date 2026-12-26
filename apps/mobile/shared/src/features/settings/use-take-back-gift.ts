import { useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import { WALLET_KEY } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";

import { GIFT_REFUSAL, takeBackGift } from "./gift";

/** Take back a waiting gift (MESITA-4324), for the ticket row and the gift
 *  ticket: the guest confirms, the gift is taken back, a toast says the
 *  credits are back or why not, and the wallet is read again either way.
 *  `on.start` and `on.end` are the caller's own busy state. */
export function useTakeBackGift() {
  const t = useT();
  const client = useQueryClient();
  return (gift: { id: string; amount: string; place: string }, on: { start: () => void; end: () => void }): void => {
    Alert.alert(t("tickets.gift.takeBackAmount", { amount: gift.amount }), t("tickets.gift.takeBackBody", { place: gift.place }), [
      { text: t("tickets.label.keepItOpen"), style: "cancel" },
      {
        text: t("tickets.label.takeItBack"),
        onPress: () => {
          on.start();
          void takeBackGift(gift.id)
            .then((back) => toast(t("pay.send.backInBalance", { amount: moneyLabel(back.amountCents, back.currency) })))
            .catch((err: unknown) => toast(t(GIFT_REFUSAL[err instanceof EdgeError ? err.code : ""] ?? "pay.send.takeBackFailed")))
            .finally(() => {
              on.end();
              void client.invalidateQueries({ queryKey: WALLET_KEY });
            });
        },
      },
    ]);
  };
}

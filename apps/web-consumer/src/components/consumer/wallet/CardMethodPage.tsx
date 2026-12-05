"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Screen } from "@/components/consumer/nav/Screen";
import { EFError } from "@/lib/api/_invoke";
import { apiRemoveCard, CARD_REFUSAL, type SavedCard } from "@/lib/api/cards";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { toast } from "@/lib/toast";
import { goBack } from "@/lib/navigate";
import { href } from "@/lib/routes/href";
import { CardBody } from "./MethodSheet";
import { useWallet } from "./use-wallet";
import { useT } from "@/i18n/useT";

/** /wallet/cards/<id> — one saved card (MESITA-4112). Remove goes back to
 *  Payment methods, its opener since MESITA-4526. */
export function CardMethodPage({ cardId }: { cardId: string }) {
  const router = useRouter();
  const getSupabase = useLazyBrowserSupabase();
  const t = useT();
  const { wallet, failed, reread } = useWallet({ withCards: true });
  const [gone, setGone] = useState(false);
  const card = (wallet?.cards ?? []).find((c) => c.id === cardId) ?? null;

  async function remove(saved: SavedCard) {
    try {
      await apiRemoveCard(getSupabase(), saved.id);
      toast.success(t("me.methods.removed"));
      setGone(true);
      reread();
      goBack(router, href("meMethods"));
    } catch (err) {
      const code = err instanceof EFError ? err.code : null;
      toast.error((code && CARD_REFUSAL[code]) || t("me.generic"));
    }
  }

  // A read that failed says nothing about the card.
  const unread = !gone && !card && (wallet ? !wallet.cards : failed);
  const missing = gone || (!!wallet?.cards && !card);
  return (
    <Screen title={card ? `•••• ${card.last4}` : "Card"} paper scrolls>
      <div className="px-4 pt-5 pb-8">
        {card ? <CardBody card={card} onRemove={remove} /> : null}
        {missing ? <p className="text-muted-foreground text-sm">{t("me.methods.notOnAccount")}</p> : null}
        {unread ? (
          <div className="border-border bg-card flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm">
            <span>{t("me.methods.cardFailed")}</span>
            <button type="button" className="font-semibold underline" onClick={reread}>
              Retry
            </button>
          </div>
        ) : null}
        {!wallet && !failed ? <p className="text-muted-foreground text-sm">{t("me.methods.opening")}</p> : null}
      </div>
    </Screen>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, Wallet as WalletIcon } from "lucide-react";
import { AddCreditsCardDialog } from "./AddCreditsCardDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { photoUrl } from "@mesita/place-profile";
import { href } from "@/lib/routes/href";
import { navigateTo } from "@/lib/navigate";
import { PlaceActionRow } from "@/components/consumer/pay/PlaceActionRow";
import { Skeleton } from "@/components/shared/Skeleton";
import { PAY_ROW, PAY_ROW_TEXT, PAY_THUMB } from "@/components/consumer/pay/pay-sections";
import { cn } from "@/lib/utils";
import type { useWallet } from "./use-wallet";
import { money } from "@/lib/api/wallet";
import { useT } from "@/i18n/useT";

/** Photos of the first cards load eagerly; the rest lazily. The page waits
 *  for these to decode before it shows (MESITA-3814). */
const EAGER_CARDS = 3;
/** The longest the page waits on those photos: a slow photo never holds it. */
const PHOTO_WAIT_MS = 800;

/** Resolves once every photo is decoded (or failed), or after `ms`. */
function decodeAll(urls: string[], ms: number): Promise<void> {
  const each = urls.map((src) => {
    const img = new Image();
    img.src = src;
    return img.decode().catch(() => undefined);
  });
  return Promise.race([Promise.all(each).then(() => undefined), new Promise<void>((r) => setTimeout(r, ms))]);
}

// PAY'S LOYALTY CARDS TAB (Pato, 2026-11-23, MESITA-4765: "loyalty cards at
// the right you are going to display, well, the loyalty cards"): only the
// cards, then Add Loyalty Card; the tab names the box, so it has no title.
// The nearby places that led the box (MESITA-4497) are the Nearby Offers tab,
// so every card is listed here and draws its own pending box.
export function WalletSection({
  onReady,
  state,
}: {
  /** Told once the Wallet has painted (MESITA-4376): /pay keeps its buttons in bones until then. */
  onReady?: () => void;
  /** The page's one Wallet read (MESITA-6212: Pay's Payment method card
   *  reads the same answer, with saved cards). */
  state: ReturnType<typeof useWallet>;
}) {
  const t = useT();
  const router = useRouter();
  const { wallet, failed, credits, reread } = state;
  const [addOpen, setAddOpen] = useState(false);

  // The first Credits photos, decoded before the page shows.
  const photoKey = (credits ?? [])
    .slice(0, EAGER_CARDS)
    .map((r) => r.card.photo)
    .filter((p): p is string => !!p)
    .map((p) => photoUrl(p, "thumb"))
    .join("\n");
  // Painted once, the page stays: a refresh swaps it whole, never blanks it.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (!wallet || painted) return;
    let cancelled = false;
    void decodeAll(photoKey ? photoKey.split("\n") : [], PHOTO_WAIT_MS).then(() => {
      if (!cancelled) setPainted(true);
    });
    return () => {
      cancelled = true;
    };
  }, [wallet, photoKey, painted]);
  const ready = painted || (failed && !wallet);
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);

  const cards = credits ?? [];
  // One state drives the card rows and the error.
  const creditsState: "loading" | "failed" | "empty" | "rows" =
    failed && !wallet ? "failed" : !ready || !wallet || credits === null ? "loading" : cards.length === 0 ? "empty" : "rows";

  return (
    <div className="flex flex-col" data-wallet>
      {wallet?.settling ? (
        <p className="text-muted-foreground px-3 py-2 text-sm" role="status">
          {t("pay.card.confirming")}
        </p>
      ) : null}

      {/* Boxes 8px in and 8px apart (MESITA-4851). */}
      <div className="flex flex-col gap-2 p-2">
        {creditsState === "rows"
          ? cards.map((row) => {
              const gone = row.balance.place === null;
              const name = row.card.name || t("pay.code.aPlace");
              return (
                <PlaceActionRow
                  key={row.card.key}
                  name={name}
                  photo={row.card.photo}
                  amount={money(Math.max(row.card.available_cents, 0), row.card.currency)}
                  subtitle={gone ? t("pay.row.askSupport") : null}
                  pending={!gone && row.balance.pending_cents > 0 ? money(row.balance.pending_cents, row.card.currency) : null}
                  disabled={gone}
                  placeId={row.placeId}
                  giftHref={!gone && wallet?.can_send === true && row.card.available_cents > 0 ? href("walletPlaceSend", { placeId: row.placeId }) : null}
                  onOpen={() => navigateTo(router, href("walletPlace", { placeId: row.placeId }), { motion: "drill" })}
                />
              );
            })
          : null}
        {creditsState === "loading" ? (
          <>
            <Skeleton className="h-14 w-full rounded-xl" aria-hidden />
            <Skeleton className="h-14 w-full rounded-xl" aria-hidden />
          </>
        ) : null}
        {/* ADD ANOTHER CARD, LAST (Pato, 2026-11-21, MESITA-4573: "in
            loyalty cards below offer option to add extra card"): one row in
            the cards' shape, opening MESITA-4088's "Loyalty Cards add
            themselves" dialog. With no card it is the tab's one row
            (MESITA-4765, D5). Not while the cards load. */}
        {creditsState !== "loading" ? (
          <button type="button" onClick={() => setAddOpen(true)} className={cn(PAY_ROW, "bg-card border-border hover:bg-muted rounded-xl border")} data-wallet-add-card>
            <span className={cn(PAY_THUMB, "bg-muted text-foreground")} aria-hidden>
              <Plus className="h-4 w-4" strokeWidth={2.25} />
            </span>
            <span className={cn(PAY_ROW_TEXT, "min-w-0 flex-1 truncate")}>Add Loyalty Card</span>
            <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
          </button>
        ) : null}
      </div>
      <AddCreditsCardDialog open={addOpen} onClose={() => setAddOpen(false)} />
      {creditsState === "failed" ? (
        <div className="p-3">
          <EmptyState
            inline
            icon={WalletIcon}
            title={t("pay.wallet.creditsFailed")}
            description={t("pay.checkConnection")}
            action={{ label: "Try again", onClick: reread }}
          />
        </div>
      ) : null}

    </div>
  );
}

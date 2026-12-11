"use client";

// The Mesita fee row (MESITA-6648): Mesita's 10% on the bids a place accepts,
// owed on each bid and charged to the place's card once a month on Mesita's
// own Stripe account. One row under Stripe: the fee in the owner's words, the
// card, one pill and one button (Add card / Change card). An unpaid charge
// (declined, or no card) pauses the place's bids; the row says so in red and
// adding a card tries the charge again at once. Only with the bid_fee_charge
// flag on (the server sends no bid_fee otherwise).
//
// The card page is Stripe Checkout in setup mode; it comes back here with
// `?fee_card=saved`, and the row then stores the card (business-fee-card-sync).

import { useEffect, useRef, useState } from "react";
import { CreditCardIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { placeTabHref, returnUrl } from "@/lib/routes";
import { type PlaceBidFee, startFeeCardSetup, syncFeeCard } from "@/lib/business-api";
import { money } from "@/lib/credit-lines";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ACTION, CONTROLS, MARK, QUIET, ROW, STACK, STACK_TEXT } from "./rows";

/** "Visa •••• 4242"; the brand alone, or null with no card. */
export function cardLabel(card: PlaceBidFee["card"]): string | null {
  if (!card) return null;
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : "Card";
  return card.last4 ? `${brand} •••• ${card.last4}` : brand;
}

/** The row's grey line: what is owed and when, or why bids are paused. */
export function feeLine(fee: PlaceBidFee): { key: string; amount?: number; red: boolean } {
  if (fee.open?.status === "no_card") return { key: "offers.feeNoCard", amount: fee.open.amount_cents, red: true };
  if (fee.open?.status === "failed") return { key: "offers.feeFailed", amount: fee.open.amount_cents, red: true };
  if (fee.owed_cents > 0) return { key: "offers.feeOwed", amount: fee.owed_cents, red: false };
  return { key: "offers.feeAbout", red: false };
}

export function MesitaFeeRow({
  placeId,
  initial,
  canEdit,
  cardBack,
  onError,
}: {
  placeId: string;
  initial: PlaceBidFee;
  canEdit: boolean;
  /** Back from the card page (`?fee_card=saved`): store the card now. */
  cardBack: boolean;
  onError: (message: string) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [fee, setFee] = useState(initial);
  const [busy, setBusy] = useState<"open" | "sync" | null>(cardBack ? "sync" : null);
  const synced = useRef(false);

  useEffect(() => {
    if (!cardBack || synced.current) return;
    synced.current = true;
    void attempt(syncFeeCard(placeId)).then((r) => {
      setBusy(null);
      if (r.ok) setFee(r.data);
      else onError(r.error);
    });
  }, [cardBack, placeId, onError]);

  async function addCard() {
    setBusy("open");
    const r = await attempt(startFeeCardSetup(placeId, returnUrl(placeTabHref(placeId, "payments"))));
    if (!r.ok) {
      setBusy(null);
      onError(r.error);
      return;
    }
    window.location.assign(r.data.url);
  }

  const line = feeLine(fee);
  const card = cardLabel(fee.card);
  const paid = fee.last_paid
    ? t("offers.feeLastPaid", {
      amount: money(fee.last_paid.amount_cents, fee.currency),
      date: new Date(fee.last_paid.paid_at).toLocaleDateString(dateLocale(language), { day: "numeric", month: "short" }),
    })
    : null;
  const pill = fee.paused
    ? { label: "Bids paused", color: "red" as const }
    : card
    ? { label: "Card on file", color: "green" as const }
    : { label: "No card", color: "grey" as const };

  return (
    <div className={cn(ROW, STACK)} data-place-state="mesita-fee">
      <div className={cn("flex items-center gap-4", STACK_TEXT)}>
        <span className={MARK}>
          <CreditCardIcon size={20} weight="bold" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-sans text-base font-semibold tracking-[-0.015em]">Mesita fee</h2>
          <p className={line.red ? "text-status-red-foreground" : "text-muted-foreground"}>
            {busy === "sync"
              ? t("offers.feeSaving")
              : t(line.key, line.amount === undefined ? {} : { amount: money(line.amount, fee.currency) })}
          </p>
          {card || paid ? <p className="text-muted-foreground">{[card, paid].filter(Boolean).join(" · ")}</p> : null}
        </div>
      </div>
      <div className={CONTROLS}>
        <StatusBox label={pill.label} color={pill.color} />
        {canEdit ? (
          <button
            type="button"
            className={cn(ACTION, card && !fee.paused ? QUIET : null)}
            disabled={busy !== null}
            onClick={() => void addCard()}
          >
            {busy === "open" ? "Opening…" : card ? "Change card" : "Add card"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

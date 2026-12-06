"use client";

import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { brandLabel, type SavedCard } from "@/lib/api/cards";
import { PRIMARY, SECONDARY } from "./wallet-buttons";
import { useT } from "@/i18n/useT";

/** The yes/no before a saved card is removed (MESITA-4590), asked the same on
 *  Payment methods and on the card's own page. `card` null = closed. */
export function RemoveCardDialog({
  card,
  busy,
  onConfirm,
  onCancel,
}: {
  card: SavedCard | null;
  busy: boolean;
  onConfirm: (card: SavedCard) => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <LocalDialog open={card !== null} onClose={() => (busy ? undefined : onCancel())} ariaLabel="Remove this card">
      <div className="flex flex-col px-4 pt-5 pb-8" data-remove-card-confirm>
        <h2 className="text-xl font-semibold">
          {card
            ? t("me.methods.removeTitle", { card: `${brandLabel(card.brand)} •••• ${card.last4}` })
            : t("me.methods.removeThis")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{t("me.methods.addAgain")}</p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            className={PRIMARY}
            onClick={() => {
              if (card) onConfirm(card);
            }}
          >
            {busy ? "Removing…" : "Remove"}
          </button>
          <button type="button" disabled={busy} className={SECONDARY} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </LocalDialog>
  );
}

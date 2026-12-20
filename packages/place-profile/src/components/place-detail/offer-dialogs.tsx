"use client";

import { createPortal } from "react-dom";
import { Ticket } from "lucide-react";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";
import { creditsOwedBy } from "../../lib/credits-help";
import { timeOfDay } from "../../lib/money";
import { bonusWaitSec, bonusWaitWords } from "../../lib/offers";
import { useModal } from "./use-modal";

/** CONFIRM YOUR PURCHASE (Pato, 2026-11-30, MESITA-5354, his pick D1): before
 *  any charge, even with a saved card. What you pay now and on which card,
 *  the credit ready now, and the bonus with when it lands. Pay charges;
 *  Cancel keeps the basket. Nothing is charged until this Pay. */
export function ConfirmPay({
  place,
  pay,
  bonus,
  wait,
  card,
  timeZone,
  onPay,
  onCancel,
}: {
  /** The place that sells and owes the credit (MESITA-7246). */
  place: string;
  pay: string;
  /** The bonus as it reads, or null when the basket has none. */
  bonus: string | null;
  wait: number;
  card: string | null;
  /** The place's timezone: the bonus time reads there (MESITA-6154). */
  timeZone: string | null;
  onPay: () => void;
  onCancel: () => void;
}) {
  const t = usePlaceProfileT();
  const locale = usePlaceProfileLocale();
  // Focus once on open, the close handler through a ref (MESITA-6154).
  const dialog = useModal<HTMLDivElement>(onCancel);
  const host = document.getElementById("mesita-app-card");
  // The rounded wait decides "lands …" or "now" (MESITA-5937): under half a
  // second is now, never "Bonus, lands now".
  const waitSec = bonusWaitSec(wait);
  const at = waitSec > 0 ? timeOfDay(Date.now() + waitSec * 1000, timeZone) : "";
  const row = "flex items-baseline justify-between gap-3 py-ds-md";
  return createPortal(
    <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-ds-dim p-6")} onClick={onCancel} data-offer-confirm>
      <div
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="offer-confirm-title"
        className="bg-card flex w-full max-w-sm cursor-auto flex-col rounded-ds-xl p-6 shadow-ds-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="offer-confirm-title" className="text-foreground text-ds-title-3 font-bold">
          {t("confirmTitle")}
        </h2>
        <dl className="divide-border mt-3 flex flex-col divide-y text-ds-callout tabular-nums">
          <div className={row}>
            <dt className="text-muted-foreground">{t("confirmPayNow")}{card ? <span className="block text-ds-subhead">{card}</span> : null}</dt>
            <dd className="text-foreground font-semibold">{pay}</dd>
          </div>
          <div className={row}>
            <dt className="text-muted-foreground">{t("confirmCreditNow")}</dt>
            <dd className="text-foreground font-semibold">{pay}</dd>
          </div>
          {bonus ? (
            <div className={row} data-offer-confirm-bonus>
              <dt className="text-muted-foreground">
                {waitSec > 0 ? t("confirmBonusLands", { wait: bonusWaitWords(waitSec, locale) }) : t("confirmBonusNow")}
                {at ? <span className="block text-ds-subhead">{t("confirmBonusAt", { time: at })}</span> : null}
              </dt>
              <dd className="font-semibold text-ds-positive">+{bonus}</dd>
            </div>
          ) : null}
        </dl>
        <p className="text-muted-foreground mt-3 text-ds-subhead">{creditsOwedBy(locale, place)}</p>
        <button
          type="button"
          onClick={onPay}
          className="mt-5 flex h-12 w-full items-center justify-center rounded-ds-full bg-ds-buy-credits text-ds-callout font-semibold text-ds-on-buy-credits active:opacity-ds-pressed"
          data-offer-confirm-pay
        >
          {t("payOnly", { pay })}
        </button>
        <button type="button" onClick={onCancel} className="bg-muted text-foreground mt-2 flex h-12 w-full items-center justify-center rounded-ds-full text-ds-callout font-semibold">
          {t("wordCancel")}
        </button>
      </div>
    </div>,
    host ?? document.body,
  );
}

/** THE PLACE IS FULL (Pato, 2026-11-24, MESITA-4923: "a more prettier
 *  notification when the place is full and has issued enough credit"): a
 *  centred white window, not a red toast. The limit counts this basket, so a
 *  smaller one may still fit; the basket stays. */
export function PlaceFull({ name, onClose }: { name: string; onClose: () => void }) {
  const t = usePlaceProfileT();
  const dialog = useModal<HTMLDivElement>(onClose);
  const host = document.getElementById("mesita-app-card");
  return createPortal(
    <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-ds-dim p-6")} onClick={onClose} data-place-full>
      <div
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="place-full-title"
        aria-describedby="place-full-line"
        className="bg-card flex w-full max-w-sm cursor-auto flex-col items-center gap-2 rounded-ds-xl p-6 text-center shadow-ds-float"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="mb-2 flex h-16 w-16 items-center justify-center rounded-ds-full bg-ds-buy-credits-wash text-ds-positive">
          <Ticket className="h-8 w-8" strokeWidth={2.25} aria-hidden />
        </span>
        <h2 id="place-full-title" className="text-foreground text-ds-title-3 font-bold">
          {t("placeFullTitle")}
        </h2>
        <p id="place-full-line" className="text-muted-foreground text-ds-callout leading-snug">
          {t("placeFullLine", { name })}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="bg-foreground text-paper mt-4 flex h-12 w-full items-center justify-center rounded-ds-full text-ds-callout font-semibold"
        >
          {t("wordGotIt")}
        </button>
      </div>
    </div>,
    host ?? document.body,
  );
}

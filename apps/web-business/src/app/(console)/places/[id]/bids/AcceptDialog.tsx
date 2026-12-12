"use client";

// The Accept window (MESITA-6544, Pato's mockup: "simple, not SaaS"). A
// native <dialog>, RowModal's shape. "Accept Ana's bid?", the falling bonus,
// the pie of what the place receives now (green) and the bonus it owes in
// food (red), three lines (You receive MX$1,000 now · Mesita's fee MX$100,
// billed monthly · You owe the guest MX$1,410 in food; MESITA-6768), one
// sentence that says it all, then Not now · Accept at 70.42%.
//
// ACCEPT MOVES REAL MONEY. Every figure is the server's, and refreshes with
// every 5 s read while the window is open. The answer decides what shows:
//   200 accepted     the panel closes this and opens the bid's ticket
//   202 processing   "The guest's payment is still going through." and the
//                    reads go on; no win is shown until the list says so
//   409 / 403 / 503  the server's own sentence, and the list reads again
//   404              the bid is gone: the panel closes this and reads again
//   500 / no answer  UNKNOWN: no failure is shown, Accept stays off, and the
//                    list reads until the bid settles (the panel closes this
//                    once it leaves the live list)
// Accept is off while a press is out, so one press is one request.

import { useEffect, useId, useRef } from "react";
import { Trans } from "react-i18next";
import { XIcon } from "@phosphor-icons/react/dist/ssr";
import type { PlaceBid } from "@/lib/business-api";
import { bidMoney, guestFirst, pctLabel } from "@/lib/bids";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { BidPie } from "./BidPie";

/** What the window shows under the sentence. */
export type AcceptState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "processing"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "unknown" };

/** The bonus lands this many hours after Accept (BID_BONUS_WAIT_SEC). */
const BONUS_HOURS = 1;

export const ACCEPT_BUTTON =
  "bg-status-green-foreground hover:bg-status-green-foreground/90 inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold text-white disabled:opacity-50";

export function AcceptDialog({
  bid,
  secondsLeft,
  state,
  onAccept,
  onClose,
}: {
  bid: PlaceBid;
  secondsLeft: number;
  state: AcceptState;
  onAccept: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => opener?.focus();
  }, []);

  const cur = bid.currency;
  const name = guestFirst(bid.guest);
  const pct = pctLabel(bid.bonus_bps);
  const busy = state.kind === "submitting" || state.kind === "processing" || state.kind === "unknown";
  const blocked = busy || bid.fits === false || secondsLeft <= 0;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        // Esc never walks away from a press that is still out.
        if (state.kind === "submitting") e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && state.kind !== "submitting") onClose();
      }}
      className={cn(
        "border-border bg-card text-foreground hidden overflow-y-auto border p-0 shadow-elev backdrop:bg-black/40 open:block",
        "m-auto max-h-[88vh] w-[min(30rem,calc(100vw-2rem))] rounded-2xl",
        "max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)]",
      )}
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold">
              {t("bids.acceptTitle", { name })}
            </h2>
            <p className="text-muted-foreground mt-0.5 text-sm">{t("bids.bonusFalling", { pct })}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={state.kind === "submitting"}
            onClick={onClose}
            className={cn("text-muted-foreground hover:bg-muted hover:text-foreground -mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full", FOCUS_RING_CLASS)}
          >
            <XIcon size={18} weight="bold" aria-hidden />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <BidPie
            cashCents={bid.amount_cents}
            bonusCents={bid.bonus_cents}
            creditCents={bid.credit_cents}
            currency={cur}
            label={t("bids.pieLabel", { credit: bidMoney(bid.credit_cents, cur), amount: bidMoney(bid.amount_cents, cur), bonus: bidMoney(bid.bonus_cents, cur) })}
            size={140}
          />
          <div className="flex min-w-0 flex-col gap-2 text-base tabular-nums">
            <p className="text-status-green-foreground">
              <Trans i18nKey="bids.youReceiveNow" values={{ amount: bidMoney(bid.amount_cents, cur) }} components={{ b: <strong /> }} />
            </p>
            <p className="text-muted-foreground text-sm">{t("bids.feeMonthly", { amount: bidMoney(bid.fee_cents, cur) })}</p>
            <p className="text-status-red-foreground font-semibold">{t("bids.youOweFood", { amount: bidMoney(bid.credit_cents, cur) })}</p>
          </div>
        </div>

        <p className="text-sm leading-relaxed">
          <Trans
            i18nKey="bids.acceptSentence"
            count={BONUS_HOURS}
            values={{
              amount: bidMoney(bid.amount_cents, cur),
              credit: bidMoney(bid.credit_cents, cur),
              bonus: bidMoney(bid.bonus_cents, cur),
              fee: bidMoney(bid.fee_cents, cur),
            }}
            components={{ b: <strong /> }}
          />
        </p>

        {bid.fits === false ? <p className="text-status-red-foreground text-sm font-semibold">{t("bids.notEnough")}</p> : null}
        {state.kind === "processing" ? (
          <p role="status" className="bg-status-blue text-status-blue-foreground rounded-lg px-3 py-2 text-sm">
            {state.message}
          </p>
        ) : state.kind === "refused" ? (
          <p role="alert" className="bg-status-red text-status-red-foreground rounded-lg px-3 py-2 text-sm">
            {state.message}
          </p>
        ) : state.kind === "unknown" ? (
          <p role="status" className="text-muted-foreground text-sm">
            {t("bids.unknown")}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={state.kind === "submitting"}
            className={cn("bg-muted hover:bg-muted/70 inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold disabled:opacity-50", FOCUS_RING_CLASS)}
          >
            Not now
          </button>
          <button type="button" onClick={onAccept} disabled={blocked} className={cn(ACCEPT_BUTTON, FOCUS_RING_CLASS)}>
            {state.kind === "submitting" ? "Accepting…" : `Accept at ${pct}`}
          </button>
        </div>
      </div>
    </dialog>
  );
}

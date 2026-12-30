"use client";

// The decision notice (MESITA-5737, Genesis A1 point 33): Mesita approved or
// rejected the place's balance limit request, and nobody who runs the place has
// read it yet (business-place-get's `credit_decision`). At the top of Payments,
// in either of its views: one sentence with the amount
// in the one money format and, for a rejection, Mesita's reason.
//
// Drawing it marks it read: the menu's dot goes at once, and the server
// stamps the line (business-credit-line-seen), so the next load on any
// device shows neither. The notice itself stays for this visit. Mesita staff
// on a place they do not run see it without stamping it (the server's rule).

import Link from "next/link";
import { useEffect } from "react";
import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Card } from "@/components/shell/Page";
import { markCreditDecisionSeen } from "@/lib/api/credit";
import { attempt } from "@/lib/attempt";
import { money, type CreditDecision } from "@/lib/credit-lines";
import { commerceHref } from "@/lib/routes";
import { markCreditDecisionShown } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";

/** The size asked for, the new total in US$; a granted one in the place's
 *  currency. */
const amountOf = (d: CreditDecision): string => (d.usd_cents !== null ? money(d.usd_cents, "USD") : money(d.local_cents, d.currency));

export function CreditDecisionNotice({
  placeId,
  decision,
  special = false,
  openCapital = false,
}: {
  placeId: string;
  decision: CreditDecision;
  /** MESITA-7726: the decision is on a Mesita Capital request
   *  (business-payments-get's `special.decision`). It says so, and it is
   *  marked read with its own kind; the menu's dot is the balance limit's. */
  special?: boolean;
  /** MESITA-8162: a link to Capital, where Growth capacity is asked for
   *  again. The email about it opens another of Partner's pages. */
  openCapital?: boolean;
}) {
  const t = useT();
  const lineId = decision.line_id;
  useEffect(() => {
    if (!special) markCreditDecisionShown(lineId);
    // Idempotent on the server: a second call (Strict Mode, another tab)
    // stamps nothing. A failed one leaves it unread for the next load.
    void attempt(markCreditDecisionSeen(placeId, lineId, special ? "special" : undefined)).then((r) => {
      if (!r.ok) console.error("[business] credit decision not marked read:", r.error);
    });
  }, [placeId, lineId, special]);

  const approved = decision.decision === "approved";
  const amount = amountOf(decision);
  // MESITA-5802: the decision's own status colour, a glyph that says it
  // without colour alone, and the reason wrapping under the sentence.
  const Icon = approved ? CheckCircleIcon : XCircleIcon;
  return (
    <Card className="flex items-start gap-3 text-ds-subhead">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", approved ? "bg-status-green text-status-green-foreground" : "bg-status-red text-status-red-foreground")}>
        <Icon size={20} weight="fill" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p role="status" className="text-foreground text-ds-callout font-semibold break-words" data-credit-decision={decision.decision}>
          {t(`${special ? "credit.special" : "credit"}.${approved ? "decisionApproved" : "decisionRejected"}`, { amount })}
        </p>
        {approved ? (
          <p className="text-muted-foreground break-words" data-credit-decision-live>
            {t("credit.decisionLive")}
          </p>
        ) : (
          <p className="text-muted-foreground break-words" data-credit-decision-reason>
            {decision.note ? t("credit.decisionReason", { reason: decision.note }) : t("credit.decisionNoReason")}
          </p>
        )}
        {openCapital ? (
          <Link href={commerceHref(placeId, "capital", "special-capacity")} className={cn("w-fit rounded-sm font-semibold underline underline-offset-2", FOCUS_RING_CLASS)}>
            {t("credit.special.openCapital")}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

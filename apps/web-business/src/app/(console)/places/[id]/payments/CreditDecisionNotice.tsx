"use client";

// The decision notice (MESITA-5737, Genesis A1 point 33): Mesita approved or
// rejected the place's credit line request, and nobody who runs the place has
// read it yet (business-place-get's `credit_decision`). At the top of Payments,
// or of Onboard before the place is onboarded: one sentence with the amount
// in the one money format and, for a rejection, Mesita's reason.
//
// Drawing it marks it read: the menu's dot goes at once, and the server
// stamps the line (business-credit-line-seen), so the next load on any
// device shows neither. The notice itself stays for this visit. Mesita staff
// on a place they do not run see it without stamping it (the server's rule).

import { useEffect } from "react";
import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { Card } from "@/components/shell/Page";
import { markCreditDecisionSeen } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { money, type CreditDecision } from "@/lib/credit-lines";
import { markCreditDecisionShown } from "@/lib/shell-place";

/** The amount the owner is told: the line in the place's currency, with the
 *  US$ it was requested at when that is another currency. */
function amountOf(d: CreditDecision): string {
  const local = money(d.local_cents, d.currency);
  return d.usd_cents === null || d.currency === "USD" ? local : `${local} (${money(d.usd_cents, "USD")})`;
}

export function CreditDecisionNotice({ placeId, decision }: { placeId: string; decision: CreditDecision }) {
  const t = useT();
  const lineId = decision.line_id;
  useEffect(() => {
    markCreditDecisionShown(lineId);
    // Idempotent on the server: a second call (Strict Mode, another tab)
    // stamps nothing. A failed one leaves it unread for the next load.
    void attempt(markCreditDecisionSeen(placeId, lineId)).then((r) => {
      if (!r.ok) console.error("[business] credit decision not marked read:", r.error);
    });
  }, [placeId, lineId]);

  const approved = decision.decision === "approved";
  // MESITA-6751: an approval's local amount is fixed when the owner accepts
  // it, so the notice names the US$ size and the step left.
  const amount = approved && decision.usd_cents !== null ? money(decision.usd_cents, "USD") : amountOf(decision);
  // MESITA-5802: the decision's own status colour, a glyph that says it
  // without colour alone, and the reason wrapping under the sentence.
  const Icon = approved ? CheckCircleIcon : XCircleIcon;
  return (
    <Card className="flex items-start gap-3 text-sm">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", approved ? "bg-status-green text-status-green-foreground" : "bg-status-red text-status-red-foreground")}>
        <Icon size={20} weight="fill" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p role="status" className="text-foreground text-base font-semibold break-words" data-credit-decision={decision.decision}>
          {approved ? t("credit.decisionApproved", { amount }) : t("credit.decisionRejected", { amount })}
        </p>
        {approved ? (
          <p className="text-muted-foreground break-words" data-credit-decision-accept>
            {t("credit.decisionAccept")}
          </p>
        ) : (
          <p className="text-muted-foreground break-words" data-credit-decision-reason>
            {decision.note ? t("credit.decisionReason", { reason: decision.note }) : t("credit.decisionNoReason")}
          </p>
        )}
      </div>
    </Card>
  );
}

"use client";

// Credit (MESITA-5460, Pato 2026-12-02: "separate offers and credit"). The
// Credits card that was on Offers (MESITA-5440), whole: the Agreement row,
// the Credit line row (the eight cases of `creditLineCase`), the lines table,
// the request dialog. Offers keeps one shortcut row here. Anchors:
//   #loyalty-cards-agreement · signed at an older terms version reads
//                              unsigned, "A new version is ready to sign"
//                              "View agreement" opens the text as signed,
//                              its date, signer and version (MESITA-5604)
//   #credit-lines            · the limit is the sum of the live lines;
//                              a rejected last request shows Mesita's reason
// The owner and Mesita staff sign and request; the server refuses anyone else.
// MESITA-5802 (design pass): each row leads with its mark tile and says its
// state in a status box; the sentences read from the console catalogs.

import { useState } from "react";
import { TestBand } from "@mesita/place-profile";
import { Card } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "../payments/CreditLineRow";
import { CreditLinesTable } from "../payments/CreditLinesTable";
import { CreditLineRequestDialog } from "../payments/CreditLineRequestDialog";
import { AgreementDialog, AgreementRow, SignedAgreementDialog, useAgreement } from "./AgreementRow";
import { creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref } from "@/lib/routes";
import { stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import type { CreditDecision } from "@/lib/credit-lines";
import { CreditDecisionNotice } from "./CreditDecisionNotice";
import { useLanguage, useT } from "@/i18n/useT";

const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";

export function CreditsPanel({
  placeId,
  initial,
  decision = null,
}: {
  placeId: string;
  initial: PlacePayments;
  /** MESITA-5737: Mesita's unread decision on a request, shown on top. */
  decision?: CreditDecision | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit, test_mode: testMode } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [error, setError] = useState<string | null>(null);
  // MESITA-5604: "View agreement" opens the text as it was signed.
  const [viewing, setViewing] = useState(false);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the lines and the request catalog together.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);
  // Step 1 lives on Offers: the Stripe Account takes cards in the server's mode.
  const takesCards = stripeTakesCards(initial);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setCreditLimit(r.data.credit_limit ?? null);
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  const live = lines.some((l) => l.state === "live");
  const room = creditLimit?.limit_cents != null && live ? headline(creditLimit.limit_cents, creditLimit.outstanding_cents) : null;
  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });
  const rowCase = creditLineCase({
    limit: creditLimit,
    lines,
    catalog,
    currency,
    takesCards,
    agreementSigned: contract.signed,
    now: flow.openedAt,
    formatDay: day,
    t,
    stripeHref: `${placeTabHref(placeId, "payments")}#stripe-account`,
  });

  // Signing (./AgreementRow, shared with Onboard's second step, MESITA-5597).
  const agreement = useAgreement({
    placeId,
    onError: setError,
    onSigned: (signed) => {
      setContract(signed);
      void refetch();
    },
    // MESITA-6029: no answer; the server's read says whether it signed.
    onUnknown: () => {
      void refetch().then((now) => {
        if (now?.contract?.signed) setError(null);
      });
    },
  });

  return (
    <>
      {decision ? <CreditDecisionNotice placeId={placeId} decision={decision} /> : null}
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}

      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        {/* No card header since MESITA-5465: the page title says Credit. */}
        <ul className="divide-border divide-y">
          <AgreementRow contract={contract} canEdit={canEdit} next={takesCards} flow={agreement} onView={() => setViewing(true)} mark />
          <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} />
        </ul>
        <CreditLinesTable lines={lines} />
        <footer className={FOOT}>
          <p>{t("credit.honored")}</p>
        </footer>
      </Card>

      <AgreementDialog contract={contract} currency={currency} flow={agreement} />
      <SignedAgreementDialog contract={contract} open={viewing} onClose={() => setViewing(false)} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-sm break-words shadow-sm")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground px-1 text-sm">{t("credit.ownerOnly")}</p> : null}
    </>
  );
}

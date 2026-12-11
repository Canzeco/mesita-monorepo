"use client";

// Payments › Accounts (MESITA-6713, board V5; was the Credit disclosure,
// MESITA-6275/6298): one box, its rows in Pato's order (2026-12-11: "stripe
// account, credit account, credit line, in that order"): the Stripe row
// (passed in: Payments owns its button), the Credit Account (Agreement row),
// the Credit line row (the eight cases of `creditLineCase`) with the lines
// table, then the bid fee card when its flag is on (passed in). The request
// and signing dialogs live here. A change here tells Payments (`onChange`) so
// the switches' pause and locks move too. Anchors:
//   #loyalty-cards-agreement · signed at an older terms version reads
//                              unsigned, "A new version is ready to sign";
//                              "View agreement" opens the text as signed
//   #credit-lines            · the limit is the sum of the live lines;
//                              a rejected last request shows Mesita's reason
// The owner and Mesita staff sign and request; the server refuses anyone else.

import { useState } from "react";
import type { ReactNode } from "react";
import { Card } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLinesTable } from "./CreditLinesTable";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { AgreementDialog, AgreementRow, SignedAgreementDialog, useAgreement } from "./AgreementRow";
import { creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";

const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";

export function AccountsCard({
  placeId,
  initial,
  stripeRow,
  feeRow,
  onChange,
}: {
  placeId: string;
  initial: PlacePayments;
  /** The Stripe account row, first. */
  stripeRow: ReactNode;
  /** The bid fee card row (MesitaFeeRow), last; null without its flag. */
  feeRow?: ReactNode;
  /** The server snapshot moved (a signature, a line): Payments refetches. */
  onChange?: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [error, setError] = useState<string | null>(null);
  // MESITA-5604: "View agreement" opens the text as it was signed.
  const [viewing, setViewing] = useState(false);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the lines and the request catalog together.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);
  // Step 1 is the Stripe card above: the Stripe Account takes cards in the server's mode.
  const takesCards = stripeTakesCards(initial);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setCreditLimit(r.data.credit_limit ?? null);
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    if (r.data.contract) setContract(r.data.contract);
    onChange?.();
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
    stripeHref: "#stripe-account",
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
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <section aria-labelledby="payments-accounts">
          <h2 id="payments-accounts" className="px-5 py-3.5 font-sans text-lg font-semibold sm:px-6">
            {t("offers.accountsTitle")}
          </h2>
          <div id="stripe-account" className="border-border scroll-mt-24 border-t">
            {stripeRow}
          </div>
          <ul id="credits-account" className="divide-border border-border scroll-mt-24 divide-y border-t">
            <AgreementRow contract={contract} canEdit={canEdit} next={takesCards} flow={agreement} onView={() => setViewing(true)} mark />
            <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} catalog={catalog} />
          </ul>
          <CreditLinesTable lines={lines} />
          {feeRow ? (
            <div id="mesita-fee" className="border-border scroll-mt-24 border-t">
              {feeRow}
            </div>
          ) : null}
          <footer className={FOOT}>
            <p>{t("credit.honored")}</p>
          </footer>
        </section>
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

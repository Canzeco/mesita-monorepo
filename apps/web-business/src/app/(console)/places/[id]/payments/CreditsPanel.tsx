"use client";

// Credit, the second card of Payments (MESITA-6275, Pato 2026-12-06: "Merge
// Offers and Credit into one page called Payments"; its own page from
// MESITA-5460): the Agreement row, the Credit line row (the eight cases of
// `creditLineCase`), the lines table, the request dialog. PaymentsPanel draws
// it under Stripe and owns the test band; a change here tells it (`onChange`)
// so the offers' pause and counts move too. Anchors:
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
import { GaugeIcon } from "@phosphor-icons/react/dist/ssr";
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

export function CreditsPanel({
  placeId,
  initial,
  onChange,
}: {
  placeId: string;
  initial: PlacePayments;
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
        {/* A header again since MESITA-6275: the page title says Payments. */}
        <header className="border-border flex items-center gap-4 border-b px-5 py-4 text-sm sm:px-6">
          <span className="bg-muted text-foreground grid size-10 shrink-0 place-items-center rounded-xl">
            <GaugeIcon size={22} weight="bold" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="font-sans text-base font-semibold">Credit</h2>
            <p className="text-muted-foreground">{t("credit.cardAbout")}</p>
          </div>
        </header>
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

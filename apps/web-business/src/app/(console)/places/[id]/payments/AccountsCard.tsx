"use client";

// Commerce › Account › Accounts (MESITA-6713): one box, its rows in Pato's
// order: the Stripe row (passed in: ./SetupPanel owns its button), the Commerce
// account (Agreement row), the Balance limit row (`creditLineCase`) and the
// requests. The request and terms dialogs live here. Anchors:
//   #loyalty-cards-agreement · accepted at an older terms version reads
//                              not accepted, "A new version is ready to sign";
//                              "View agreement" opens the text as accepted
//   #credit-lines            · the balance limit
//   #special-capacity        · Future Sales capacity (MESITA-7726), only when the
//                              server sent `special`: its own row, request
//                              dialog and requests, under the balance limit's
// The owner and Mesita staff accept and request; the server refuses anyone else.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLinesTable } from "./CreditLinesTable";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { GuarantorDialogs, GuarantorRow, useGuarantorLink } from "./Guarantor";
import { AgreementDialog, AgreementRow, SignedAgreementDialog, useAgreement } from "./AgreementRow";
import { creditLineCase, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import type { SpecialPayments } from "@/lib/special";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";

const FOOT = "border-hairline text-muted-foreground border-t px-4 py-4 text-ds-footnote sm:px-6";

export function AccountsCard({
  placeId,
  initial,
  stripeRow,
}: {
  placeId: string;
  initial: PlacePayments;
  /** The Stripe account row, first. */
  stripeRow: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [error, setError] = useState<string | null>(null);
  // MESITA-7125: null while the Commerce account's terms ask for no guarantor.
  const [guarantor, setGuarantor] = useState(initial.guarantor);
  const link = useGuarantorLink({ placeId, guarantor, onMade: setGuarantor, onError: setError });
  // MESITA-5604: "View agreement" opens the text as it was signed.
  const [viewing, setViewing] = useState(false);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the lines and the request catalog together.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);
  // MESITA-7726: Future Sales capacity, the second box: null while the Special
  // gate is off, and then nothing of it draws.
  const [special, setSpecial] = useState<SpecialPayments | null>(initial.special);
  // Step 1 is the Stripe card above: the Stripe Account takes cards in the server's mode.
  const takesCards = stripeTakesCards(initial);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
    if (!r.ok) return null;
    setCreditLimit(r.data.credit_limit ?? null);
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    setSpecial(r.data.special);
    if (r.data.contract) setContract(r.data.contract);
    setGuarantor(r.data.guarantor);
    // The credit bar is the page's (./CommercePage), read on the server.
    router.refresh();
    return r.data;
  }

  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });
  const rowCase = creditLineCase({
    canEdit,
    limit: creditLimit,
    lines,
    catalog,
    currency,
    agreementSigned: contract.signed,
    formatDay: day,
    t,
  });

  // Future Sales capacity's own flow and row: its lines, its sizes, its terms.
  const specialLines = special?.lines ?? [];
  const specialFlow = useCreditLines({ placeId, lines: specialLines, catalog: special?.catalog ?? null, refetch, onPageError: setError, special: true });
  const specialCase = special
    ? creditLineCase({
        canEdit,
        limit: special.capacity ? { limit_cents: special.capacity.limit_cents, outstanding_cents: special.capacity.used_cents, fee_bps: null } : null,
        lines: specialLines,
        catalog: special.catalog,
        currency,
        agreementSigned: contract.signed,
        formatDay: day,
        t,
        special: true,
      })
    : null;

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
          <h2 id="payments-accounts" className={cn(CARD_TITLE_CLASS, "px-4 pt-5 pb-4 sm:px-6 sm:pt-5 sm:pb-4")}>
            {t("offers.accountsTitle")}
          </h2>
          <div id="stripe-account" className="border-hairline scroll-mt-24 border-t">
            {stripeRow}
          </div>
          <ul id="credits-account" className="divide-hairline border-hairline scroll-mt-24 divide-y border-t">
            <AgreementRow contract={contract} canEdit={canEdit} next={takesCards} flow={agreement} onView={() => setViewing(true)} />
            {guarantor ? <GuarantorRow guarantor={guarantor} canEdit={canEdit} flow={link} /> : null}
            <CreditLineRow rowCase={rowCase} flow={flow} />
          </ul>
          <CreditLinesTable lines={lines} />
          {specialCase ? (
            <>
              <ul className="divide-hairline border-hairline divide-y border-t">
                <CreditLineRow rowCase={specialCase} flow={specialFlow} special />
              </ul>
              <CreditLinesTable lines={specialLines} special />
            </>
          ) : null}
          <footer className={FOOT}>
            <p>{t("credit.honored")}</p>
          </footer>
        </section>
      </Card>

      <GuarantorDialogs flow={link} />
      <AgreementDialog contract={contract} currency={currency} currencyOpen={false} owes={creditLimit && creditLimit.outstanding_cents > 0 ? moneyLabel(creditLimit.outstanding_cents, creditLimit.currency) : null} flow={agreement} />
      <SignedAgreementDialog contract={contract} open={viewing} onClose={() => setViewing(false)} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} lines={lines} flow={flow} /> : null}
      {specialFlow.open && special?.catalog ? <CreditLineRequestDialog catalog={special.catalog} currency={currency} lines={specialLines} flow={specialFlow} special /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-ds-subhead break-words shadow-ds-card")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground px-1 text-ds-subhead">{t("credit.ownerOnly")}</p> : null}
    </>
  );
}

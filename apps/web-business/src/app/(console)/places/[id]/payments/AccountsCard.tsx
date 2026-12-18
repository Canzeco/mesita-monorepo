"use client";

// Commerce › Account › Accounts (MESITA-6713, board V5; was the Credit disclosure,
// MESITA-6275/6298): one box, its rows in Pato's order (2026-12-11: "stripe
// account, credit account, credit line, in that order"): the Stripe row
// (passed in: ./SetupPanel owns its button), the Commerce agreement (Agreement row),
// the Credit line row (the eight cases of `creditLineCase`) while it has
// something to press, and the lines table. The request and signing dialogs live here. On Commerce › Account
// (MESITA-7230). Anchors:
//   #loyalty-cards-agreement · signed at an older terms version reads
//                              unsigned, "A new version is ready to sign";
//                              "View agreement" opens the text as signed
//   #credit-lines            · the limit is the sum of the live lines;
//                              a rejected last request shows Mesita's reason
// The owner and Mesita staff sign and request; the server refuses anyone else.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLinesTable } from "./CreditLinesTable";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { GuarantorDialogs, GuarantorRow, useGuarantorLink } from "./Guarantor";
import { AgreementDialog, AgreementRow, SignedAgreementDialog, useAgreement } from "./AgreementRow";
import { creditLineCase, includedCredit, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";

const FOOT = "border-hairline text-muted-foreground border-t px-4 py-3.5 text-[0.8125rem] sm:px-6";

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
  const { language } = useLanguage();
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [error, setError] = useState<string | null>(null);
  // MESITA-7125: null while the Commerce agreement's text asks for no guarantor.
  const [guarantor, setGuarantor] = useState(initial.guarantor);
  const link = useGuarantorLink({ placeId, guarantor, onMade: setGuarantor, onError: setError });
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
    setGuarantor(r.data.guarantor);
    // The credit bar is the page's (./CommercePage), read on the server.
    router.refresh();
    return r.data;
  }

  const live = lines.some((l) => l.state === "live");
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
          <h2 id="payments-accounts" className={cn(CARD_TITLE_CLASS, "px-4 pt-4.5 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4")}>
            {t("offers.accountsTitle")}
          </h2>
          <div id="stripe-account" className="border-hairline scroll-mt-24 border-t">
            {stripeRow}
          </div>
          <ul id="credits-account" className="divide-hairline border-hairline scroll-mt-24 divide-y border-t">
            <AgreementRow contract={contract} canEdit={canEdit} next={takesCards} flow={agreement} onView={() => setViewing(true)} />
            {guarantor ? <GuarantorRow guarantor={guarantor} canEdit={canEdit} flow={link} /> : null}
            {/* MESITA-7239: a live line with nothing to press is said by the
                credit bar above and the line below. */}
            {live && rowCase.action === "none" && !rowCase.link && !rowCase.reason ? null : (
              <CreditLineRow rowCase={rowCase} lines={lines} flow={flow} catalog={catalog} />
            )}
          </ul>
          <CreditLinesTable lines={lines} />
          <footer className={FOOT}>
            <p>{t("credit.honored")}</p>
          </footer>
        </section>
      </Card>

      <GuarantorDialogs flow={link} />
      <AgreementDialog contract={contract} currency={currency} brings={live ? null : includedCredit(catalog)} owes={creditLimit && creditLimit.outstanding_cents > 0 ? moneyLabel(creditLimit.outstanding_cents, creditLimit.currency) : null} flow={agreement} />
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

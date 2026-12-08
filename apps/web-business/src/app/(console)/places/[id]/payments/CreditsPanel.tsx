"use client";

// Credit, the second card of Payments (MESITA-6275; its own page from
// MESITA-5460): the Agreement row, the Credit line row (the eight cases of
// `creditLineCase`), the lines table, the request dialog. A disclosure since
// MESITA-6298 (Pato: "is okay if credits is drop list"): the header says the
// state in one line and a StatusBox; PaymentsPanel owns whether it is open
// and the test band. A change here tells it (`onChange`) so the offers'
// pause and counts move too. Anchors:
//   #loyalty-cards-agreement · signed at an older terms version reads
//                              unsigned, "A new version is ready to sign"
//                              "View agreement" opens the text as signed,
//                              its date, signer and version (MESITA-5604)
//   #credit-lines            · the limit is the sum of the live lines;
//                              a rejected last request shows Mesita's reason
// The owner and Mesita staff sign and request; the server refuses anyone else.

import { useState } from "react";
import { CaretDownIcon, GaugeIcon } from "@phosphor-icons/react/dist/ssr";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { Card } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLinesTable } from "./CreditLinesTable";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { AgreementDialog, AgreementRow, needsResign, SignedAgreementDialog, useAgreement } from "./AgreementRow";
import { creditLineCase, headline, money, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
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
  open,
  onToggle,
  onChange,
}: {
  placeId: string;
  initial: PlacePayments;
  /** The body shows (PaymentsPanel decides: open while setup is unfinished). */
  open: boolean;
  onToggle: () => void;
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

  // The header's one line and one status, from what this card already holds.
  const resign = needsResign(contract);
  const pending = lines.some((l) => l.state === "pending");
  const summary = [
    contract.signed ? t("offers.agreementSigned") : resign ? t("offers.agreementNew") : t("offers.agreementUnsigned"),
    room
      ? room.over
        ? t("offers.creditOver", { amount: money(room.cents, currency) })
        : t("offers.creditLeft", { amount: money(room.cents, currency) })
      : live
        ? null
        : pending
          ? t("offers.creditWaiting")
          : t("offers.creditNone"),
  ]
    .filter(Boolean)
    .join(" · ");
  const status: { label: string; color: StatusColor } = !contract.signed
    ? resign
      ? { label: "New version", color: "amber" }
      : { label: "Not signed", color: "grey" }
    : live
      ? { label: "Live", color: "green" }
      : pending
        ? { label: "Pending", color: "amber" }
        : { label: "No line", color: "grey" };

  return (
    <>
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <h2 className="font-sans text-base">
          <button
            type="button"
            aria-expanded={open}
            aria-controls="credits-body"
            onClick={onToggle}
            className={cn("hover:bg-muted/40 flex w-full items-center gap-4 px-5 py-4 text-left text-sm sm:px-6", FOCUS_RING_CLASS)}
            data-credit-toggle
          >
            <span className="bg-muted text-foreground grid size-10 shrink-0 place-items-center rounded-xl">
              <GaugeIcon size={22} weight="bold" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold">Credit</span>
              <span className="text-muted-foreground block break-words">{summary}</span>
            </span>
            <StatusBox label={status.label} color={status.color} />
            <CaretDownIcon size={18} weight="bold" aria-hidden className={cn("text-muted-foreground shrink-0 transition-transform", open && "rotate-180")} />
          </button>
        </h2>
        <div id="credits-body" hidden={!open} className="border-border border-t">
          <p className="text-muted-foreground px-5 pt-3 text-sm sm:px-6">{t("credit.cardAbout")}</p>
          <ul className="divide-border divide-y">
            <AgreementRow contract={contract} canEdit={canEdit} next={takesCards} flow={agreement} onView={() => setViewing(true)} mark />
            <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} />
          </ul>
          <CreditLinesTable lines={lines} />
          <footer className={FOOT}>
            <p>{t("credit.honored")}</p>
          </footer>
        </div>
      </Card>

      <AgreementDialog contract={contract} currency={currency} flow={agreement} />
      <SignedAgreementDialog contract={contract} open={viewing} onClose={() => setViewing(false)} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-[calc(var(--bar-h,0px)_+_1rem)] z-40 text-sm break-words shadow-sm")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground px-1 text-sm">{t("credit.ownerOnly")}</p> : null}
    </>
  );
}

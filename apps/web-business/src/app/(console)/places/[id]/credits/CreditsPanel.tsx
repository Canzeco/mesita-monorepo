"use client";

// Credit (MESITA-5460, Pato 2026-12-02: "separate offers and credit"). The
// Credits card that was on Offers (MESITA-5440), whole: the Agreement row,
// the Credit line row (the eight cases of `creditLineCase`), the lines table,
// the request dialog. Offers keeps one shortcut row here. Anchors:
//   #loyalty-cards-agreement · signed at an older terms version reads
//                              unsigned, "A new version is ready to sign"
//   #credit-lines            · the limit is the sum of the live lines
// The owner and Mesita staff sign and request; the server refuses anyone else.

import { useState } from "react";
import { TestBand } from "@mesita/place-profile";
import { HandCoinsIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { CreditLineRow, useCreditLines } from "../payments/CreditLineRow";
import { CreditLinesTable } from "../payments/CreditLinesTable";
import { CreditLineRequestDialog } from "../payments/CreditLineRequestDialog";
import { ACTION, CONTROLS, QUIET, ROW, ROWS, STACK, STACK_TEXT, TEXT, VALUE } from "../payments/rows";
import { creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref } from "@/lib/routes";
import { stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments, signLoyaltyCardsContract } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";

const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";

/** The currency's name in the plural (MESITA-3913). */
const CURRENCY_NAME: Record<string, string> = {
  MXN: "Mexican pesos", USD: "US dollars", CAD: "Canadian dollars", EUR: "euros", GBP: "pounds sterling",
  BRL: "Brazilian reais", COP: "Colombian pesos", CLP: "Chilean pesos", PEN: "Peruvian soles", JPY: "Japanese yen",
};

export function signedOn(c: LoyaltyCardsContract): string {
  if (!c.signed_at) return "Signed";
  // One fixed zone: the server and the browser print the same day.
  return `Signed ${day(c.signed_at)}`;
}

export function CreditsPanel({ placeId, initial }: { placeId: string; initial: PlacePayments }) {
  const currency = initial.currency ?? "MXN";
  const { can_edit: canEdit, test_mode: testMode } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [agreeing, setAgreeing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the lines and the request catalog together.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);
  // Step 1 lives on Offers: the Stripe Account takes cards in the server's mode.
  const takesCards = stripeTakesCards(initial);
  // Signed at the current terms version (an older signature reads unsigned).
  const resign = !contract.signed && (contract.outdated ?? !!contract.terms_version);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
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
    stripeHref: `${placeTabHref(placeId, "payments")}#stripe-account`,
  });

  async function agree() {
    setSigning(true);
    setError(null);
    const r = await attempt(signLoyaltyCardsContract(placeId));
    setSigning(false);
    setAgreeing(false);
    if (!r.ok) return setError(r.error);
    setContract(r.data);
    void refetch();
  }

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail="Stripe sandbox: guests pay with test cards." /> : null}

      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <header className="flex items-center gap-4 px-5 py-4 text-sm sm:px-6">
          <div className={cn("flex items-center gap-4", TEXT)}>
            <span className="bg-muted text-foreground grid size-9 shrink-0 place-items-center rounded-lg">
              <HandCoinsIcon size={20} weight="bold" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="font-sans text-base font-semibold">Credit</h2>
              <p className="text-muted-foreground">What guests can prepay here, and how much.</p>
            </div>
          </div>
        </header>
        <ul className={ROWS}>
          <li id="loyalty-cards-agreement" className={cn(ROW, STACK)} data-place-state="loyalty_cards_contract">
            <div className={STACK_TEXT}>
              <p className="font-medium">Agreement</p>
              <p className="text-muted-foreground">{resign ? "A new version is ready to sign." : "Your agreement with Mesita to run credits."}</p>
            </div>
            <div className={CONTROLS}>
              <p className={cn(VALUE, !contract.signed && "text-muted-foreground")}>
                {contract.signed ? signedOn(contract) : resign && contract.signed_at ? signedOn(contract) : "Not signed"}
              </p>
              {contract.signed ? null : (
                // Ink only when it is the next step (Stripe first), grey before.
                <button type="button" className={cn(ACTION, !takesCards && QUIET)} disabled={!canEdit || signing} onClick={() => setAgreeing(true)}>
                  Sign
                </button>
              )}
            </div>
          </li>
          <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} mark={false} />
        </ul>
        <CreditLinesTable lines={lines} />
        <footer className={FOOT}>
          <p>Credit your guests already hold is always honored.</p>
        </footer>
      </Card>

      {agreeing ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={() => !signing && setAgreeing(false)} onKeyDown={(e) => e.key === "Escape" && !signing && setAgreeing(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hc-agreement-title"
            className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="hc-agreement-title" className="text-base font-semibold">
              Credits Agreement
            </h2>
            <div className="text-muted-foreground mt-2 max-h-80 overflow-y-auto whitespace-pre-line" data-agreement-text>
              {contract.text ?? "Couldn't load the agreement. Reload the page."}
            </div>
            {/* MESITA-3923: the currency is agreed here, and fixed by the signature. */}
            <p className="mt-2 font-medium" data-agreement-currency>
              Your credits run in {currency} ({CURRENCY_NAME[currency] ?? currency}). Signing fixes it.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} autoFocus disabled={signing} onClick={() => setAgreeing(false)}>
                Cancel
              </button>
              <button type="button" className={PILL_BUTTON_CLASS} disabled={signing} onClick={() => void agree()}>
                {signing ? "Signing…" : "Agree"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground text-sm">Only the owner can sign or request credit.</p> : null}
    </>
  );
}

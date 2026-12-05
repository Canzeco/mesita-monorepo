"use client";

// The Agreement row and its Sign dialog (MESITA-3589; on the Credit page
// since MESITA-5460; one component since MESITA-5597, so the Credit page and
// Onboard's second step draw the same row and sign through the same dialog).
// Signed at an older terms version reads unsigned, "A new version is ready
// to sign". The owner and Mesita staff sign; the server refuses anyone else,
// and refuses a signature before Stripe takes payments (MESITA-5577).

import { useState } from "react";
import { ACTION, CONTROLS, QUIET, ROW, STACK, STACK_TEXT, VALUE } from "../payments/rows";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { type LoyaltyCardsContract, signLoyaltyCardsContract } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";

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

/** Signed at the current terms version, or an older signature to renew. */
export const needsResign = (c: LoyaltyCardsContract) => !c.signed && (c.outdated ?? !!c.terms_version);

export type UseAgreement = {
  /** The Sign dialog is open. */
  agreeing: boolean;
  signing: boolean;
  open: () => void;
  cancel: () => void;
  agree: () => Promise<void>;
};

/** The sign flow: the dialog's state and the one call. A refusal is the
 *  server's sentence, handed to the page's alert. */
export function useAgreement({
  placeId,
  onSigned,
  onError,
}: {
  placeId: string;
  onSigned: (contract: LoyaltyCardsContract) => void;
  onError: (message: string | null) => void;
}): UseAgreement {
  const [agreeing, setAgreeing] = useState(false);
  const [signing, setSigning] = useState(false);

  async function agree() {
    setSigning(true);
    onError(null);
    const r = await attempt(signLoyaltyCardsContract(placeId));
    setSigning(false);
    setAgreeing(false);
    if (!r.ok) return onError(r.error);
    onSigned(r.data);
  }

  return { agreeing, signing, open: () => setAgreeing(true), cancel: () => !signing && setAgreeing(false), agree };
}

/** MESITA-5604: there is a stored signature to open (current or older). */
export const hasSignature = (c: LoyaltyCardsContract) => !!c.signed_at && !!c.terms_version;

export function AgreementRow({
  contract,
  canEdit,
  next,
  flow,
  onView,
}: {
  contract: LoyaltyCardsContract;
  canEdit: boolean;
  /** Signing is the next step (Stripe takes cards): the button is ink, grey before. */
  next: boolean;
  flow: UseAgreement;
  /** MESITA-5604: opens the signed text; the link shows only with a signature. */
  onView?: () => void;
}) {
  const resign = needsResign(contract);
  return (
    <li id="loyalty-cards-agreement" className={cn(ROW, STACK)} data-place-state="loyalty_cards_contract">
      <div className={STACK_TEXT}>
        <p className="font-medium">Agreement</p>
        <p className="text-muted-foreground">
          {resign ? "A new version is ready to sign." : "Your agreement with Mesita to run credits."}
          {onView && hasSignature(contract) ? (
            <>
              {" "}
              <button type="button" className="underline underline-offset-2" onClick={onView} data-agreement-view>
                View agreement
              </button>
            </>
          ) : null}
        </p>
      </div>
      <div className={CONTROLS}>
        <p className={cn(VALUE, !contract.signed && "text-muted-foreground")}>
          {contract.signed ? signedOn(contract) : resign && contract.signed_at ? signedOn(contract) : "Not signed"}
        </p>
        {contract.signed ? null : (
          <button type="button" className={cn(ACTION, !next && QUIET)} disabled={!canEdit || flow.signing} onClick={flow.open}>
            Sign
          </button>
        )}
      </div>
    </li>
  );
}

export function AgreementDialog({ contract, currency, flow }: { contract: LoyaltyCardsContract; currency: string; flow: UseAgreement }) {
  if (!flow.agreeing) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={flow.cancel} onKeyDown={(e) => e.key === "Escape" && flow.cancel()}>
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
          <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} autoFocus disabled={flow.signing} onClick={flow.cancel}>
            Cancel
          </button>
          <button type="button" className={PILL_BUTTON_CLASS} disabled={flow.signing} onClick={() => void flow.agree()}>
            {flow.signing ? "Signing…" : "Agree"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** MESITA-5604: the agreement as it was signed, from the stored signature:
 *  its date, signer and version, and the text whose hash it stored. Never a
 *  newer text: with no matching text it says so instead. */
export function SignedAgreementDialog({ contract, open, onClose }: { contract: LoyaltyCardsContract; open: boolean; onClose: () => void }) {
  if (!open || !hasSignature(contract)) return null;
  const by = contract.signed_by_email ? ` by ${contract.signed_by_email}` : "";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hc-signed-agreement-title"
        className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="hc-signed-agreement-title" className="text-base font-semibold">
          Credits Agreement
        </h2>
        <p className="text-muted-foreground mt-1 text-xs break-words" data-signed-agreement-meta>
          {`${signedOn(contract)}${by} · Version ${contract.terms_version}`}
        </p>
        <div className="text-muted-foreground mt-3 max-h-80 overflow-y-auto whitespace-pre-line" data-signed-agreement-text>
          {contract.signed_text ?? "The text of this version isn't available here. Ask Mesita for a copy."}
        </div>
        <div className="mt-6 flex justify-end">
          <button type="button" className={PILL_BUTTON_CLASS} autoFocus onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

// The Agreement row and its Sign dialog (MESITA-3589; one component since
// MESITA-5597, so Payments' management view and its onboarding's second step
// draw the same row and sign through the same dialog).
// Signed at an older terms version reads unsigned, "A new version is ready
// to sign". The owner and Mesita staff sign; the server refuses anyone else,
// and signing comes before Stripe (MESITA-7260).
// "COMMERCE AGREEMENT" (MESITA-7661, Pato 2026-12-22): the step, this dialog
// and the signed row say agreement and Sign; "Commerce account" still names
// the account itself.
// SIGNED TWICE (MESITA-7260, Pato 2026-12-17: "just a modal with scroll where
// you display TOS and i click accept twice"): Accept opens once the text was
// scrolled to its end, then a plain No or Yes. No identity check for now; the
// full contract and Docusign come later (MESITA-7261).
//
// MESITA-7561 (Pato, 2026-12-20): while nothing locks the place's currency the
// owner picks it in the dialog, MXN, USD or CAD; Accept sends it and the
// signature fixes it.
//
// MESITA-5895: both dialogs keep Tab and Escape inside the box
// (useModalKeys), and a signature Mesita made for the place reads "by Mesita",
// never a staff member's email.

import { useEffect, useRef, useState } from "react";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import { ACCOUNT_ROW, ACTION, CONTROLS, LABEL, QUIET } from "./rows";
import { FOCUS_RING_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { type LoyaltyCardsContract, signLoyaltyCardsContract } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { LoadFailed } from "@/components/shell/Page";
import { useModalKeys } from "@/lib/use-modal-keys";
import { word } from "@/i18n/word";

/** The currency's name in the plural (MESITA-3913). */
const CURRENCY_NAME: Record<string, string> = {
  get MXN() { return word("commerce.label.mexicanPesos"); }, get USD() { return word("commerce.label.usDollars"); }, get CAD() { return word("commerce.label.canadianDollars"); }, get EUR() { return word("commerce.label.euros"); }, get GBP() { return word("commerce.label.poundsSterling"); },
  get BRL() { return word("commerce.label.brazilianReais"); }, get COP() { return word("commerce.label.colombianPesos"); }, get CLP() { return word("commerce.label.chileanPesos"); }, get PEN() { return word("commerce.label.peruvianSoles"); }, get JPY() { return word("commerce.label.japaneseYen"); },
};

function signedOn(c: LoyaltyCardsContract, t: TFunction, lng: string): string {
  if (!c.signed_at) return t("commerce.label.signed");
  // One fixed zone: the server and the browser print the same day.
  return t("credit.signed.on", { date: day(c.signed_at, undefined, lng) });
}

/** Signed at the current terms version, or an older signature to renew. */
const needsResign = (c: LoyaltyCardsContract) => !c.signed && (c.outdated ?? !!c.terms_version);

type UseAgreement = {
  /** The Sign dialog is open. */
  agreeing: boolean;
  signing: boolean;
  open: () => void;
  cancel: () => void;
  /** MESITA-7561: `currency` is the owner's pick, sent only while it is open. */
  agree: (currency?: string) => Promise<void>;
};

/** The sign flow: the dialog's state and the one call. A refusal is the
 *  server's sentence, handed to the page's alert. A call with no answer may
 *  have signed (MESITA-6029): `onUnknown` lets the page read what the server
 *  holds, so the row never stays "Not signed" over a signature. */
export function useAgreement({
  placeId,
  onSigned,
  onError,
  onUnknown,
}: {
  placeId: string;
  onSigned: (contract: LoyaltyCardsContract) => void;
  onError: (message: string | null) => void;
  onUnknown: () => void;
}): UseAgreement {
  const [agreeing, setAgreeing] = useState(false);
  const [signing, setSigning] = useState(false);

  async function agree(currency?: string) {
    setSigning(true);
    onError(null);
    const r = await attempt(signLoyaltyCardsContract(placeId, currency));
    setSigning(false);
    setAgreeing(false);
    if (!r.ok) {
      onError(r.error);
      // No answer, or 500 `internal`: the outcome is unknown.
      if (!r.code || r.code === "internal") onUnknown();
      return;
    }
    onSigned(r.data);
  }

  return { agreeing, signing, open: () => setAgreeing(true), cancel: () => !signing && setAgreeing(false), agree };
}

/** MESITA-5604: there is a stored signature to open (current or older). */
const hasSignature = (c: LoyaltyCardsContract) => !!c.signed_at && !!c.terms_version;

export function AgreementRow({
  contract,
  canEdit,
  next,
  flow,
  onView,
}: {
  contract: LoyaltyCardsContract;
  canEdit: boolean;
  /** Signing is the next step: the button is ink, grey before. */
  next: boolean;
  flow: UseAgreement;
  /** MESITA-5604: opens the signed text; the link shows only with a signature. */
  onView?: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const resign = needsResign(contract);
  // MESITA-5802: the state is a status box (signed green, a new version to
  // sign amber, never signed grey), the date of the signature under it.
  const date = contract.signed_at && (contract.signed || resign) ? day(contract.signed_at, undefined, language) : null;
  return (
    <li id="loyalty-cards-agreement" className={ACCOUNT_ROW} data-place-state="loyalty_cards_contract">
      <span className={LABEL}>{t("commerce.label.commerceAgreement")}</span>
      <div className="min-w-0">
        <p className="break-words">{contract.new_owner ? t("credit.agreementNewOwner") : resign ? t("credit.agreementNewVersion") : t("credit.agreementAbout")}</p>
        {date ? <p className="text-muted-foreground mt-0.5 text-ds-footnote tabular-nums">{date}</p> : null}
      </div>
      <div className={CONTROLS}>
        <span data-agreement-state={contract.signed ? "signed" : resign ? "resign" : "unsigned"}>
          <StatusBox label={contract.signed ? t("commerce.label.signed") : contract.new_owner ? t("commerce.label.newOwner") : resign ? t("commerce.label.newVersion") : t("commerce.label.notSigned")} color={contract.signed ? "green" : contract.new_owner || resign ? "amber" : "grey"} />
        </span>
        {onView && hasSignature(contract) ? (
          <button type="button" className={cn(ACTION, QUIET)} onClick={onView} data-agreement-view>
            {t("commerce.label.viewAgreement")}
          </button>
        ) : null}
        {contract.signed ? null : (
          <button type="button" className={cn(ACTION, !next && QUIET)} disabled={!canEdit || flow.signing} onClick={flow.open}>
            {t("commerce.label.sign")}
          </button>
        )}
      </div>
    </li>
  );
}

type AgreementDialogProps = {
  contract: LoyaltyCardsContract;
  currency: string;
  /** MESITA-7561: nothing locks the currency yet, so the owner picks it here. */
  currencyOpen: boolean;
  /** The balance guests hold here, for a new owner (MESITA-7108). */
  owes: string | null;
  flow: UseAgreement;
};

/** Mounted only while it is open, so each opening starts unread. */
export function AgreementDialog(props: AgreementDialogProps) {
  return props.flow.agreeing ? <AgreementBox {...props} /> : null;
}

/** MESITA-7561 (Pato, 2026-12-20): the currencies an owner picks, one per
 *  Stripe Connect country; the server's TERMS_CURRENCIES. */
const PICKABLE = ["MXN", "USD", "CAD"] as const;
const SYMBOL: Record<string, string> = { MXN: "MX$", USD: "US$", CAD: "CA$" };

function AgreementBox({ contract, currency, currencyOpen, owes, flow }: AgreementDialogProps) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  const [read, setRead] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // The place's currency is the first pick; one outside the three is no pick.
  const [picked, setPicked] = useState<string | null>((PICKABLE as readonly string[]).includes(currency) ? currency : null);
  const choosing = currencyOpen && !contract.signed;
  const agreed = choosing ? picked : currency;
  useModalKeys(box, true, flow.cancel);
  // Read to the end: the text's last line came into view. A text that fits
  // with no scroll is read at once. Focus starts on the text, so the arrow
  // keys scroll it.
  useEffect(() => {
    text.current?.focus();
    if (!end.current) return;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setRead(true), { root: text.current });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (confirming) no.current?.focus();
  }, [confirming]);
  const name = (c: string) => CURRENCY_NAME[c] ?? c;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ds-dim p-4" role="presentation" onClick={flow.cancel}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hc-agreement-title"
        className="bg-background flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl text-ds-subhead shadow-ds-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 sm:px-6 sm:pt-6">
          <h2 id="hc-agreement-title" className="text-ds-callout font-semibold">
            {t("commerce.label.commerceAgreement")}
          </h2>
        </div>
        {/* MESITA-5948: no text is the shell's failure, inline; Try again
            reads the page afresh (the dialog lives on Payments). */}
        <div className="flex min-h-0 flex-1 flex-col px-5 pt-4 sm:px-6">
          {contract.text ? (
            <div
              ref={text}
              tabIndex={0}
              role="region"
              aria-labelledby="hc-agreement-title"
              className="bg-muted/40 border-border min-h-32 flex-1 overflow-y-auto rounded-xl border p-4 leading-relaxed whitespace-pre-line"
              data-agreement-text
            >
              {contract.text}
              <div ref={end} className="h-px" aria-hidden />
            </div>
          ) : (
            <div data-agreement-text-failed>
              <LoadFailed inline title={t("credit.agreementLoadFailed")} onRetry={() => window.location.reload()} />
            </div>
          )}
        </div>
        {/* MESITA-3923, MESITA-7561: the currency is agreed here, and fixed by the signature. */}
        <div className="px-5 pt-5 sm:px-6" data-agreement-currency={agreed ?? ""}>
          {choosing ? (
            <>
              <p id="hc-agreement-currency" className="font-semibold">{t("credit.currencyPick")}</p>
              <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="hc-agreement-currency">
                {PICKABLE.map((c) => {
                  const on = picked === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={flow.signing || confirming}
                      data-agreement-currency-pick={c}
                      onClick={() => setPicked(c)}
                      className={cn(
                        "flex min-h-14 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition disabled:opacity-60",
                        on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted",
                        FOCUS_RING_CLASS,
                      )}
                    >
                      <span className="text-ds-subhead font-semibold tabular-nums">{`${SYMBOL[c]} ${c}`}</span>
                      <span className={cn("text-ds-caption-1", on ? "text-background/75" : "text-muted-foreground")}>{name(c)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-muted-foreground mt-2">{t("credit.currencyLocks")}</p>
            </>
          ) : (
            <p className="font-medium">{t("commerce.label.balanceCurrency", { currency: `${currency} (${name(currency)})` })}</p>
          )}
          {contract.new_owner && owes ? (
            <p className="mt-1 font-medium" data-agreement-owes>
              {t("credit.agreementOwes", { amount: owes })}
            </p>
          ) : null}
        </div>
        {/* The foot: a rule above, the hint or the question left, the buttons right. */}
        <div className="border-border mt-5 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6" data-agreement-confirm={confirming || undefined}>
          {confirming ? (
            <>
              <p className="font-semibold">{choosing && agreed ? t("credit.agreementConfirmIn", { currency: name(agreed) }) : t("credit.agreementConfirm")}</p>
              <div className="ml-auto flex gap-2">
                <button ref={no} type="button" className={cn(PILL_BUTTON_CLASS, "h-10 px-4 text-ds-subhead", QUIET)} disabled={flow.signing} onClick={() => setConfirming(false)}>
                  {t("commerce.label.no")}
                </button>
                <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 px-4 text-ds-subhead")} disabled={flow.signing} onClick={() => void flow.agree(choosing ? agreed ?? undefined : undefined)}>
                  {flow.signing ? t("commerce.label.signing") : t("commerce.label.yesISign")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-muted-foreground" aria-live="polite">
                {contract.text && !read ? t("credit.agreementScroll") : choosing && !picked ? t("credit.currencyPickFirst") : null}
              </p>
              <div className="ml-auto flex gap-2">
                <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 px-4 text-ds-subhead", QUIET)} onClick={flow.cancel}>
                  {t("common.label.cancel")}
                </button>
                {/* No Accept to a text the owner could not read, or with no currency. */}
                <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 px-4 text-ds-subhead")} disabled={!contract.text || !read || !agreed} onClick={() => setConfirming(true)}>
                  {t("commerce.label.sign")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** MESITA-5604: the agreement as it was signed, from the stored signature:
 *  its date, signer and version, and the text whose hash it stored. Never a
 *  newer text: with no matching text it says so instead. */
export function SignedAgreementDialog({ contract, open, onClose }: { contract: LoyaltyCardsContract; open: boolean; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const box = useRef<HTMLDivElement>(null);
  const shown = open && hasSignature(contract);
  useModalKeys(box, shown, onClose);
  if (!shown) return null;
  const by = contract.signed_by_mesita ? ` ${t("credit.signed.byMesita")}` : contract.signed_by_email ? ` ${t("credit.signed.by", { email: contract.signed_by_email })}` : "";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ds-dim p-4" role="presentation" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hc-signed-agreement-title"
        className="bg-background w-full max-w-sm rounded-2xl p-6 text-ds-subhead shadow-ds-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="hc-signed-agreement-title" className="text-ds-callout font-semibold">
          {t("commerce.label.commerceAgreement")}
        </h2>
        <p className="text-muted-foreground mt-1 text-ds-caption-1 break-words" data-signed-agreement-meta>
          {`${signedOn(contract, t, language)}${by} · ${t("credit.signed.version", { version: contract.terms_version })}`}
        </p>
        <div className="text-muted-foreground mt-3 max-h-80 overflow-y-auto whitespace-pre-line" data-signed-agreement-text>
          {contract.signed_text ?? t("credit.agreementTextMissing")}
        </div>
        <div className="mt-6 flex justify-end">
          <button type="button" className={PILL_BUTTON_CLASS} autoFocus onClick={onClose}>
            {t("common.label.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

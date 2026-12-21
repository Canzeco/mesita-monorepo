"use client";

// The guarantor of the place's Commerce account (MESITA-7125): the person who
// signs the Commerce account beside the owner, when its text asks for one
// (`guarantor` is null until then, and nothing here shows). One link, made by
// the owner and sent by the owner: the server answers it once and keeps only
// its hash, so the dialog says to copy it now, and a new link kills the last.
// Shared by Payments' third setup step and by the Guarantor row of Accounts.

import { useRef, useState } from "react";
import type { TFunction } from "i18next";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { createGuarantorLink } from "@/lib/api/guarantor";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import type { Guarantor } from "@/lib/guarantor";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { useModalKeys } from "@/lib/use-modal-keys";
import { cn } from "@/lib/utils";
import { ACCOUNT_ROW, ACTION, CONTROLS, LABEL, QUIET } from "./rows";
import { word } from "@/i18n/word";

/** Where the guarantor stands, in one line. */
export function guarantorSays(g: Guarantor, t: TFunction, lng: string): string {
  const on = (at: string | null) => (at ? day(at, undefined, lng) : "");
  if (g.state === "signed") return t("guarantor.signed", { name: g.legal_name ?? "", date: on(g.signed_at) });
  if (g.state === "invited") return t("guarantor.invited", { date: on(g.invited_at) });
  return t(g.state === "none" ? "guarantor.about" : "guarantor.locked");
}

/** The button a guarantor who has not signed leaves the owner with. */
export const guarantorButton = (g: Guarantor): string | null => (g.state === "none" ? word("commerce.label.shareLink") : g.state === "invited" ? word("commerce.label.newLink") : null);

export function useGuarantorLink({ placeId, guarantor, onMade, onError }: {
  placeId: string;
  guarantor: Guarantor | null;
  onMade: (guarantor: Guarantor | null) => void;
  onError: (message: string | null) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    onError(null);
    const r = await attempt(createGuarantorLink(placeId));
    setBusy(false);
    setAsking(false);
    if (!r.ok) return onError(r.error);
    setUrl(r.data.url);
    onMade(r.data.guarantor);
  }
  return {
    url,
    asking,
    busy,
    make,
    /** A link already out is replaced only after the owner says so. */
    press: () => (guarantor?.state === "invited" ? setAsking(true) : void make()),
    cancel: () => !busy && setAsking(false),
    close: () => setUrl(null),
  };
}

export function GuarantorDialogs({ flow }: { flow: ReturnType<typeof useGuarantorLink> }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const close = () => {
    setCopied(null);
    flow.close();
  };
  useModalKeys(box, flow.url !== null, close);
  return (
    <>
      <ConfirmDialog open={flow.asking} title={t("guarantor.replaceTitle")} body={t("guarantor.replaceBody")} confirmLabel={t("commerce.label.newLink")} busy={flow.busy} onConfirm={() => void flow.make()} onCancel={flow.cancel} />
      {flow.url ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ds-dim p-4" role="presentation">
          <div ref={box} role="dialog" aria-modal="true" aria-labelledby="guarantor-link-title" className="bg-background w-full max-w-md rounded-2xl p-6 text-ds-subhead shadow-ds-float">
            <h2 id="guarantor-link-title" className="text-ds-callout font-semibold">{t("guarantor.dialogTitle")}</h2>
            <p className="text-muted-foreground mt-2">{t("guarantor.dialogBody")}</p>
            <p className="bg-muted mt-4 rounded-xl px-3 py-3 break-all select-all" data-guarantor-link>{flow.url}</p>
            <p className="mt-2">{t(copied === false ? "guarantor.noCopy" : "guarantor.once")}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} onClick={close}>{t("common.label.close")}</button>
              <button
                type="button"
                className={PILL_BUTTON_CLASS}
                autoFocus
                onClick={() => void navigator.clipboard.writeText(flow.url ?? "").then(() => setCopied(true), () => setCopied(false))}
              >
                {copied ? t("commerce.label.copied") : t("commerce.label.copyLink")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Accounts' row, between the Commerce account and the Balance limit. */
export function GuarantorRow({ guarantor, canEdit, flow }: { guarantor: Guarantor; canEdit: boolean; flow: ReturnType<typeof useGuarantorLink> }) {
  const t = useT();
  const { language } = useLanguage();
  const button = guarantorButton(guarantor);
  return (
    <li id="guarantor" className={ACCOUNT_ROW} data-guarantor-state={guarantor.state}>
      <span className={LABEL}>{t("commerce.label.guarantor")}</span>
      <p className="min-w-0 break-words">{guarantorSays(guarantor, t, language)}</p>
      <div className={CONTROLS}>
        <StatusBox label={guarantor.state === "signed" ? t("commerce.label.signed") : guarantor.state === "invited" ? t("commerce.label.waiting") : t("commerce.label.notSigned")} color={guarantor.state === "signed" ? "green" : guarantor.state === "invited" ? "amber" : "grey"} />
        {button ? (
          <button type="button" className={cn(ACTION, guarantor.state === "invited" && QUIET)} disabled={!canEdit || flow.busy} onClick={flow.press}>
            {button}
          </button>
        ) : null}
      </div>
    </li>
  );
}

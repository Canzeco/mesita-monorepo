"use client";

// Settings › Place › Terminate's button (MESITA-7124, MESITA-7230, MESITA-7751): the owner ends the place's Commerce
// account for good. Three steps in one dialog: what it does, what the
// restaurant will owe (read from the server when the dialog opens, and the
// amount the server checks again), a typed word. Shown only when the server
// says this person may (`commerce.can_terminate`: the flag on, the owner's
// seat, an account that signed). Every refusal leaves the account as it was;
// amount_changed goes back to the amount.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { type CommerceAccount, previewCommerceEnd, terminateCommerce } from "@/lib/api/commerce";
import { attempt } from "@/lib/attempt";

const WAITS = ["purchase_in_flight", "bill_in_flight", "bid_in_flight"];

export function TerminateCommerce({ placeId }: { placeId: string }) {
  const t = useT();
  const router = useRouter();
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [account, setAccount] = useState<CommerceAccount | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const word = t("commerce.word");
  const said = (r: { error: string; code?: string | null }) => (r.code && WAITS.includes(r.code) ? t(`commerce.wait_${r.code}`) : r.error || t("commerce.failed"));

  async function read(): Promise<CommerceAccount | null> {
    setBusy(true);
    const r = await attempt(previewCommerceEnd(placeId));
    setBusy(false);
    if (!r.ok) {
      setError(said(r));
      return null;
    }
    setAccount(r.data);
    return r.data;
  }
  function close() {
    setStep(0);
    setTyped("");
    setError(null);
  }
  async function next() {
    setError(null);
    if (step === 1) {
      const a = await read();
      if (a?.in_flight) setError(t(`commerce.wait_${a.in_flight}`));
      else if (a) setStep(2);
      return;
    }
    if (step === 2) return setStep(3);
    if (!account || typed.trim().toUpperCase() !== word) return;
    setBusy(true);
    const r = await attempt(terminateCommerce(placeId, account.commerce_account_id, account.owed_cents));
    setBusy(false);
    if (r.ok) {
      close();
      return router.refresh();
    }
    if (r.code !== "amount_changed") return setError(said(r));
    const now = await read();
    setTyped("");
    setStep(2);
    if (now) setError(t("commerce.changed", { amount: moneyLabel(now.owed_cents, now.currency) }));
  }

  const owed = account ? moneyLabel(account.owed_cents, account.currency) : "";
  const title =
    step === 3 ? t("commerce.title3", { word }) : step === 2 ? (account?.owed_cents ? t("commerce.title2", { amount: owed }) : t("commerce.title2Zero")) : t("commerce.title1");
  const body =
    step === 3 ? (
      <div className="flex flex-col gap-3">
        <input
          className="border-border bg-card text-foreground h-11 w-full rounded-xl border px-3 text-ds-callout"
          aria-label={title}
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <p>{t("commerce.final")}</p>
      </div>
    ) : step === 2 && account ? (
      <div className="flex flex-col gap-2">
        {account.guests > 0 ? <p>{t("commerce.guests", { count: account.guests })}</p> : null}
        {account.gifts > 0 ? <p>{t("commerce.gifts", { count: account.gifts })}</p> : null}
        {account.bids > 0 ? <p>{t("commerce.bids", { count: account.bids })}</p> : null}
      </div>
    ) : (
      <div className="flex flex-col gap-2">
        <p>{t("commerce.does1")}</p>
        <p>{t("commerce.does2")}</p>
        <p>{t("commerce.does3")}</p>
      </div>
    );

  return (
    <div>
      <button type="button" className="border-destructive text-destructive hover:bg-destructive/5 inline-flex h-11 items-center rounded-full border px-5 text-ds-subhead font-semibold" onClick={() => setStep(1)} data-commerce-terminate>
        {t("commerce.terminate")}
      </button>
      <ConfirmDialog
        open={step > 0}
        title={title}
        body={body}
        confirmLabel={busy ? (step === 3 ? t("commerce.busy") : t("commerce.reading")) : step === 3 ? t("commerce.confirm") : t("commerce.next")}
        cancelLabel={t("commerce.cancel")}
        danger={step === 3}
        busy={busy}
        error={error}
        onConfirm={() => void next()}
        onCancel={close}
      />
    </div>
  );
}

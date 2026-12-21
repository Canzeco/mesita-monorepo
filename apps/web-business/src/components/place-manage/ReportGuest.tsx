"use client";

// Report a guest to Mesita (MESITA-7148), inside that guest's modal on
// Customers: what happened, then Send. It reaches Admin › Reports; the guest
// is not told and nothing changes for them.

import { useId, useState } from "react";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { reportGuest } from "@/lib/api/monitor";
import { attempt } from "@/lib/attempt";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const NOTE_MAX = 1000;
const BUTTON = cn("inline-flex h-11 items-center rounded-xl px-4 text-ds-subhead font-semibold disabled:opacity-50", FOCUS_RING_CLASS);

export function ReportGuest({ placeId, customer, onBack }: { placeId: string; customer: string; onBack: () => void }) {
  const t = useT();
  const id = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    if (busy || !note.trim()) return;
    setBusy(true);
    setError(null);
    const r = await attempt(reportGuest(placeId, customer, note.trim()));
    setBusy(false);
    if (r.ok) return setSent(true);
    setError(r.code === "too_many_reports" ? t("customers.reportTooMany") : r.error);
  }

  if (sent) {
    return (
      <div className="flex flex-col items-start gap-4 pb-5">
        <p role="status" className="text-ds-subhead">{t("customers.reportSent")}</p>
        <button type="button" onClick={onBack} className={cn(BUTTON, "bg-muted hover:bg-muted/70")}>
          {t("customers.reportBack")}
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor={id} className="text-ds-subhead font-semibold">{t("customers.reportWhat")}</label>
      <textarea
        id={id}
        rows={4}
        autoFocus
        maxLength={NOTE_MAX}
        value={note}
        disabled={busy}
        onChange={(e) => setNote(e.target.value)}
        className={cn(INPUT_BASE, "px-4 py-3 text-ds-callout sm:text-ds-subhead")}
      />
      <p className="text-muted-foreground text-ds-subhead">{t("customers.reportHint")}</p>
      {error ? <p role="alert" className="text-destructive text-ds-subhead">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !note.trim()} className={cn(BUTTON, "bg-action-business text-action-business-foreground hover:opacity-90")}>
          {busy ? t("customers.reportSending") : t("customers.reportSend")}
        </button>
        <button type="button" disabled={busy} onClick={onBack} className={cn(BUTTON, "bg-muted hover:bg-muted/70")}>
          {t("customers.reportBack")}
        </button>
      </div>
    </form>
  );
}

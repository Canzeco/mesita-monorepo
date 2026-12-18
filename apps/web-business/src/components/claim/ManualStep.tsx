"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestVerification, type ClaimOutcome } from "@/lib/api/claim";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { ERROR_KEY, PRIMARY, QUIET_LINK, type ManualFields } from "./claim-ui";

export function ManualStep({
  placeId,
  flowId,
  canCall,
  reason,
  fields,
  onFields,
  onBack,
  onSent,
}: {
  placeId: string;
  flowId: string | null;
  canCall: boolean;
  /** Why the place can't be called, when that is what brought the owner here. */
  reason: string | null;
  fields: ManualFields;
  onFields: (update: (f: ManualFields) => ManualFields) => void;
  onBack: () => void;
  onSent: (o: ClaimOutcome) => void;
}) {
  const t = useT();
  const router = useRouter();
  const { name, role, contact, note } = fields;
  const set = (key: keyof ManualFields) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    onFields((f) => ({ ...f, [key]: value }));
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !!name.trim() && !!role.trim() && contact.replace(/\D/g, "").length >= 7;

  async function send() {
    setBusy(true);
    setError(null);
    const r = await attempt(requestVerification({ placeId, name, role, contact, note, flowId }));
    setBusy(false);
    if (!r.ok) {
      setError(r.code && ERROR_KEY[r.code] ? t(ERROR_KEY[r.code]) : r.error);
      return;
    }
    onSent(r.data);
    if (r.data === "already_owner") router.refresh();
  }

  const field = `${INPUT_BASE} bg-card h-11 px-3`;
  return (
    <section className="bg-muted/50 flex flex-col gap-4 rounded-2xl px-5 py-6 sm:px-6">
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold tracking-tight">{t("claim.manualTitle")}</h3>
        <p className="text-muted-foreground text-sm">
          {reason ? `${reason} ` : ""}
          {t("claim.manualBody")}
        </p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.name")}
        <input value={name} onChange={set("name")} maxLength={80} autoComplete="name" placeholder={t("claim.namePlaceholder")} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.role")}
        <input value={role} onChange={set("role")} maxLength={80} placeholder={t("claim.rolePlaceholder")} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("claim.contact")}
        <input
          value={contact}
          onChange={set("contact")}
          maxLength={40}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+52 55 1234 5678"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        <span>
          {t("claim.note")} <span className="text-muted-foreground font-normal">· {t("claim.optional")}</span>
        </span>
        <textarea
          value={note}
          onChange={set("note")}
          maxLength={500}
          rows={3}
          placeholder={t("claim.notePlaceholder")}
          className={`${INPUT_BASE} bg-card px-3 py-2`}
        />
      </label>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <button type="button" disabled={busy || !ready} onClick={() => void send()} className={PRIMARY}>
        {busy ? t("common.label.sending") : t("claim.label.sendToMesita")}
      </button>
      {canCall ? (
        <button type="button" onClick={onBack} className={cn(QUIET_LINK, "mx-auto")}>
          {t("claim.label.getACallAtThePlace")}
        </button>
      ) : null}
    </section>
  );
}

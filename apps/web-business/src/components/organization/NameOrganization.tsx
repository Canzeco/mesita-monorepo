"use client";

// The sign-up step that names your organization (MESITA-7552): the sign-in
// page's two panels, the restaurant photo and, beside it, one field and
// Continue. The page around it (app/welcome) says when it shows.

import Image from "next/image";
import { useState } from "react";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { AppBar } from "@/components/shell/AppBar";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { attempt } from "@/lib/attempt";
import { renameOrganization } from "@/lib/api/organization";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export function NameOrganization({ id, name, onward, display }: { id: string; name: string; onward: string; display: string }) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const next = draft.trim();
    if (!next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(renameOrganization(id, next));
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // A full load: post-signin reads the identity again and routes on.
    window.location.assign(onward);
  }

  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col">
      <AppBar />
      <main className="flex flex-1 flex-col lg:grid lg:grid-cols-2">
        <div className="relative h-[34dvh] min-h-52 overflow-hidden bg-[#1c1410] lg:h-auto">
          <Image src="/signin.webp" alt="" fill priority sizes="(min-width: 1024px) 90vw, 100vw" className="object-cover object-[68%_20%]" />
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/20 to-transparent" aria-hidden />
        </div>
        <div className="bg-card flex flex-1 flex-col px-5 py-10 sm:px-8 lg:px-12 lg:py-8">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-start gap-6 sm:justify-center"
          >
            <MesitaMark className="h-12 w-12" />
            <div className="flex flex-col gap-2">
              <h1 className={`${display} text-[32px] leading-tight font-bold tracking-[-0.03em] text-balance`}>{t("organization.nameTitle")}</h1>
              <p className="text-muted-foreground text-base leading-relaxed">{t("organization.nameLine")}</p>
            </div>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={80}
              autoFocus
              required
              aria-label={t("organization.label.name")}
              className={cn(INPUT_BASE, "h-13 px-4 text-base")}
            />
            {error ? (
              <p role="alert" className={cn(ERROR_BOX_CLASS, "w-full text-sm")}>
                {error}
              </p>
            ) : null}
            <button type="submit" disabled={busy || !draft.trim()} className="bg-foreground text-background h-13 w-full rounded-full px-7 text-base font-semibold hover:opacity-90 disabled:opacity-50">
              {busy ? t("general.label.saving") : t("organization.label.continue")}
            </button>
            <p className="text-muted-foreground text-sm">{t("organization.nameLater")}</p>
          </form>
        </div>
      </main>
    </div>
  );
}

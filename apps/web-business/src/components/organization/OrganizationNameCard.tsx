"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_LINE, ROW_PILL, ROW_PILL_MAIN, SettingsCard } from "@/components/place-manage/SettingsRows";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { renameOrganization } from "@/lib/api/organization";
import { initialsOf } from "@/lib/initials";
import { attempt } from "@/lib/attempt";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The organization's name (MESITA-7443), a value with Change as every
 *  settings row; `children` are more rows (Language). No logo: its initials
 *  are enough (Pato, 2026-12-18, MESITA-7453). Guests never see it. */
export function OrganizationNameCard({ id, name, canEdit, children }: { id: string; name: string; canEdit: boolean; children?: React.ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const next = (draft ?? "").trim();
    if (!next || busy) return;
    if (next === name) return setDraft(null);
    setBusy(true);
    setError(null);
    const r = await attempt(renameOrganization(id, next));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDraft(null);
    router.refresh();
  }

  return (
    <SettingsCard outside title={t("organization.label.name")}>
      <li className={ROW_LINE}>
        <span aria-hidden className="bg-foreground text-paper grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold">
          {initialsOf(name, null)}
        </span>
        {draft === null ? (
          <>
            <div className="min-w-0 flex-[1_1_12rem]">
              <p className="text-[0.9375rem] font-semibold break-words">{name}</p>
              <p className="text-muted-foreground">{t("organization.nameAbout")}</p>
            </div>
            {canEdit ? (
              <button type="button" className={ROW_PILL} onClick={() => setDraft(name)}>
                {t("general.label.change")}
              </button>
            ) : null}
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="flex min-w-0 flex-[1_1_12rem] flex-wrap items-center gap-2"
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setDraft(null);
              }}
              maxLength={80}
              autoFocus
              aria-label={t("organization.label.name")}
              className={cn(INPUT_BASE, "h-9 w-auto min-w-0 flex-[1_1_10rem] px-3 text-base sm:text-sm")}
            />
            <button type="button" className={ROW_PILL} disabled={busy} onClick={() => setDraft(null)}>
              {t("common.label.cancel")}
            </button>
            <button type="submit" disabled={busy || !draft.trim()} className={ROW_PILL_MAIN}>
              {busy ? t("general.label.saving") : t("general.label.save")}
            </button>
          </form>
        )}
        {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "w-full")}>{error}</p> : null}
      </li>
      {children}
    </SettingsCard>
  );
}

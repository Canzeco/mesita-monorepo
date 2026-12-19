"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_ACTION_CLASS, SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { LogoRow } from "./LogoRow";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { saveOrganization } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The organization's name (MESITA-7443), a value with Change as every
 *  settings row, and its logo. Guests never see either. */
export function OrganizationNameCard({ id, name, logo, canEdit }: { id: string; name: string; logo: string | null; canEdit: boolean }) {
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
    const r = await attempt(saveOrganization({ organizationId: id, name: next }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDraft(null);
    router.refresh();
  }

  return (
    <SettingsCard title={t("organization.label.business")}>
      <SettingsRow
        label={t("organization.label.name")}
        action={
          canEdit && draft === null ? (
            <button type="button" className={ROW_ACTION_CLASS} onClick={() => setDraft(name)}>
              {t("general.label.change")}
            </button>
          ) : null
        }
      >
        {draft === null ? (
          <>
            <p className="font-semibold break-words">{name}</p>
            <p className="text-muted-foreground mt-0.5 text-[0.8125rem]">{t("organization.nameAbout")}</p>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="flex flex-wrap items-center gap-2"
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
              className={cn(INPUT_BASE, "h-10 min-w-0 flex-1 px-3 text-base sm:max-w-96 sm:text-sm")}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className={cn(ROW_ACTION_CLASS, "border-action-business bg-action-business text-action-business-foreground hover:bg-action-business/90")}
            >
              {busy ? t("general.label.saving") : t("general.label.save")}
            </button>
            <button type="button" className={ROW_ACTION_CLASS} disabled={busy} onClick={() => setDraft(null)}>
              {t("common.label.cancel")}
            </button>
          </form>
        )}
        {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mt-2")}>{error}</p> : null}
      </SettingsRow>
      <LogoRow id={id} name={name} logo={logo} canEdit={canEdit} />
    </SettingsCard>
  );
}

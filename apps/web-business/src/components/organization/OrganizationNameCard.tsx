"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ROW_LINE, ROW_PILL, ROW_PILL_MAIN } from "@/components/place-manage/SettingsRows";
import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { removeOrganizationLogo, renameOrganization, uploadOrganizationLogo } from "@/lib/api/organization";
import { resizeImageFile } from "@/lib/image-resize";
import { attempt } from "@/lib/attempt";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { OrganizationMark } from "./OrganizationMark";

const ACCEPT = "image/jpeg,image/png,image/webp";
/** The server action's body cap is 4 MB; a shrunk logo is far below it. */
const MAX_SEND_BYTES = 3.8 * 1024 * 1024;

/** The organization's logo (MESITA-7537: saved the moment it is picked; with
 *  none, its initials) and its name (MESITA-7443). Guests never see either. */
export function OrganizationNameCard({ id, name, logo, canEdit }: { id: string; name: string; logo: string | null; canEdit: boolean }) {
  // Inside the Organization module (MESITA-7548), opened by its Edit button.
  const t = useT();
  const router = useRouter();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const file = useRef<HTMLInputElement>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  async function changeLogo(work: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setLogoBusy(true);
    setLogoError(null);
    const r = await attempt(work());
    setLogoBusy(false);
    if (!r.ok) return setLogoError(r.error);
    router.refresh();
  }

  const upload = (original: File) =>
    changeLogo(async () => {
      const image = await resizeImageFile(original, { maxEdge: 512 });
      if (!ACCEPT.split(",").includes(image.type)) return { ok: false, error: t("profile.photoType") };
      if (image.size > MAX_SEND_BYTES) return { ok: false, error: t("profile.photoTooLarge") };
      const form = new FormData();
      form.set("organization_id", id);
      form.set("file", image);
      return uploadOrganizationLogo(form);
    });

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
    <ul className="divide-hairline divide-y">
      {canEdit ? (
        <li className={ROW_LINE}>
          <OrganizationMark name={name} logo={logo} className="bg-foreground text-paper size-10 text-sm" />
          <div className="min-w-0 flex-[1_1_12rem]">
            <p className="text-[0.9375rem] font-semibold">{t("organization.label.logo")}</p>
            <p className="text-muted-foreground">
              {logo ? null : <>{t("organization.logoNone")} </>}
              {t("organization.logoAbout")}
            </p>
          </div>
          <input
            ref={file}
            type="file"
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = "";
              if (picked) void upload(picked);
            }}
          />
          {logo ? (
            <button type="button" className={ROW_PILL} disabled={logoBusy} onClick={() => void changeLogo(() => removeOrganizationLogo(id))}>
              {t("general.label.remove2")}
            </button>
          ) : null}
          <button type="button" className={ROW_PILL} disabled={logoBusy} onClick={() => file.current?.click()}>
            {logoBusy ? t("general.label.saving") : logo ? t("general.label.change") : t("organization.label.addLogo")}
          </button>
          {logoError ? <p role="alert" className={cn(ERROR_BOX_CLASS, "w-full")}>{logoError}</p> : null}
        </li>
      ) : null}
      <li className={ROW_LINE}>
        {canEdit ? null : <OrganizationMark name={name} logo={logo} className="bg-foreground text-paper size-10 text-sm" />}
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
    </ul>
  );
}

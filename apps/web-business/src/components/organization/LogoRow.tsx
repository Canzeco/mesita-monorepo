"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { photoUrl } from "@mesita/place-profile";
import { ROW_ACTION_CLASS, SettingsRow } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";
import { setOrganizationLogo } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { resizeImageFile } from "@/lib/image-resize";
import { initialsOf } from "@/lib/initials";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const ACCEPT = "image/jpeg,image/png,image/webp";
/** Drawn at 64 px at most. */
const MAX_EDGE = 800;

/** The organization's square logo (MESITA-7447), saved the moment it is picked. */
export function LogoRow({ id, name, logo, canEdit }: { id: string; name: string; logo: string | null; canEdit: boolean }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(original: File | null) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("organization_id", id);
      if (original) {
        const file = await resizeImageFile(original, { maxEdge: MAX_EDGE });
        if (!ACCEPT.split(",").includes(file.type)) return setError(t("profile.photoType"));
        form.set("file", file);
      }
      const r = await attempt(setOrganizationLogo(form));
      if (!r.ok) return setError(r.error);
      router.refresh();
    } catch {
      setError(t("profile.photoFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsRow
      label={t("organization.label.logo")}
      action={
        canEdit ? (
          <>
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className={ROW_ACTION_CLASS}>
              {busy ? t("general.label.saving") : logo ? t("general.label.change") : t("organization.label.addLogo")}
            </button>
            {logo ? (
              <button type="button" disabled={busy} onClick={() => void save(null)} className={ROW_ACTION_CLASS}>
                {t("general.label.remove2")}
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl(logo, "thumb")} alt="" className="size-16 rounded-2xl object-cover" />
      ) : (
        <span aria-hidden className="bg-muted text-foreground grid size-16 place-items-center rounded-2xl font-bold">
          {initialsOf(name, null)}
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        aria-label={t("organization.label.logo")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void save(file);
        }}
      />
      {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mt-2")}>{error}</p> : null}
    </SettingsRow>
  );
}

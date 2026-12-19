"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { deleteOrganization } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { PLACES } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** Only while it holds no place (MESITA-7447): each place leaves by Remove. */
export function DeleteOrganization({ id, name }: { id: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function drop() {
    setBusy(true);
    setError(null);
    const r = await attempt(deleteOrganization(id));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.replace(PLACES);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={cn(ROW_ACTION_CLASS, "border-destructive/40 text-destructive hover:bg-destructive/10 self-start")}
      >
        {t("organization.label.delete")}
      </button>
      <ConfirmDialog
        open={asking}
        danger
        title={t("organization.deleteTitle", { name })}
        body={t("organization.deleteBody")}
        confirmLabel={t("organization.label.delete")}
        busy={busy}
        error={error}
        onConfirm={() => void drop()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

"use client";

// Leave, on each organization of Account an editor or a viewer is in
// (MESITA-7453): every place of it at once (MESITA-7536). The owner never
// leaves: they move or remove the places. The button asks first in the kit's
// ConfirmDialog (danger); a refusal stays in the dialog.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { changeOrganizationTeam } from "@/lib/api/organization";
import { forgetShellPlace } from "@/lib/shell-place";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";

export function LeaveOrganization({ organizationId, placeIds, name }: { organizationId: string; placeIds: readonly string[]; name: string }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setBusy(true);
    setError(null);
    const r = await attempt(changeOrganizationTeam(organizationId, { action: "leave" }));
    setBusy(false);
    // Not found: they are already out of it, in another tab or by the owner.
    if (!r.ok && r.code !== "not_found") return setError(r.error);
    // The side menu stops naming the places you just left (MESITA-6029).
    for (const placeId of placeIds) forgetShellPlace(placeId);
    setAsking(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        aria-label={`${t("general.label.leave")}: ${name}`}
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={cn(ROW_ACTION_CLASS, "border-destructive/40 text-destructive hover:bg-destructive/10")}
      >
        {t("general.label.leave")}
      </button>
      <ConfirmDialog
        open={asking}
        danger
        title={t("account.leaveTitle", { name })}
        body={t("account.leaveBody")}
        confirmLabel={t("general.label.leave")}
        busy={busy}
        error={error}
        onConfirm={() => void leave()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

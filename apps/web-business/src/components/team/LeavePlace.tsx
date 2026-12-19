"use client";

// Leave, on each place of Account an editor or a viewer is on (MESITA-7443; a
// card on General before). The owner never leaves: staff hand the place over
// first. The button asks first in the
// kit's ConfirmDialog (danger); the same leavePlace call runs on confirm, a
// refusal stays in the dialog, and success goes to the place list as before.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { leavePlace } from "@/lib/api/team";
import { forgetShellPlace } from "@/lib/shell-place";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";

export function LeavePlace({ placeId, name }: { placeId: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setBusy(true);
    setError(null);
    const r = await attempt(leavePlace(placeId));
    if (!r.ok) {
      setBusy(false);
      return setError(r.code === "transfer_first" ? t("general.leaveTransferFirst") : r.error);
    }
    // The side menu stops naming the place you just left (MESITA-6029).
    forgetShellPlace(placeId);
    setAsking(false);
    setBusy(false);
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
        title={t("general.leaveTitle")}
        body={t("general.leaveConfirm")}
        confirmLabel={t("general.label.leavePlace")}
        busy={busy}
        error={error}
        onConfirm={() => void leave()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

"use client";

// Leave, on each place of Places an editor or a viewer is on (MESITA-7554;
// on Account's organizations, MESITA-7453; a card on General before). The owner never leaves (the server answers `take_out`): they
// transfer or remove the place on Settings › Place. The button asks first in the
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

export function LeavePlace({ placeIds, name, after, className }: { placeIds: readonly string[]; name: string; /** Where to go once you left (Settings: the place is no longer yours to see). */ after?: string; className?: string }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setBusy(true);
    setError(null);
    // Every place of the organization, one at a time (MESITA-7453); the first
    // refusal stops it, and a second press takes up where it stopped.
    for (const placeId of placeIds) {
      const r = await attempt(leavePlace(placeId));
      if (!r.ok && r.code !== "not_found") {
        setBusy(false);
        router.refresh();
        return setError(r.code === "take_out" ? t("general.leaveOwner") : r.error);
      }
      // The side menu stops naming the place you just left (MESITA-6029).
      forgetShellPlace(placeId);
    }
    setAsking(false);
    setBusy(false);
    if (after) return router.replace(after);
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
        className={className ?? cn(ROW_ACTION_CLASS, "border-destructive/40 text-destructive hover:bg-destructive/10")}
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

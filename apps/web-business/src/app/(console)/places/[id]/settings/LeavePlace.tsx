"use client";

// Leave place: the one destructive action on General, set apart in its own
// card at the foot of the page (MESITA-5805). The button asks first in the
// kit's ConfirmDialog (danger); the same leavePlace call runs on confirm, a
// refusal stays in the dialog, and success goes to the place list as before.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SignOutIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { leavePlace } from "@/lib/business-api";
import { PLACES } from "@/lib/routes";
import { forgetShellPlace } from "@/lib/shell-place";
import { attempt } from "@/lib/attempt";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export function LeavePlace({ placeId, owner }: { placeId: string; owner: boolean }) {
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
    // Stay busy on success: the dialog keeps Leave place disabled while the page navigates away.
    // The side menu stops naming the place you just left (MESITA-6029).
    forgetShellPlace(placeId);
    router.push(PLACES);
    router.refresh();
  }

  return (
    <Card className="border-destructive/30 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 text-sm">
        <h2 className="font-display text-base font-semibold">Leave place</h2>
        <p className="text-muted-foreground mt-0.5">
          {t("general.leaveAbout")}
          {owner ? ` ${t("general.leaveOwnerAbout")}` : null}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={cn(
          "border-destructive/40 text-destructive hover:bg-destructive/10 inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors",
          FOCUS_RING_CLASS,
        )}
      >
        <SignOutIcon size={16} aria-hidden />
        Leave place
      </button>
      <ConfirmDialog
        open={asking}
        danger
        title={t("general.leaveTitle")}
        body={t("general.leaveConfirm")}
        confirmLabel="Leave place"
        busy={busy}
        error={error}
        onConfirm={() => void leave()}
        onCancel={() => setAsking(false)}
      />
    </Card>
  );
}

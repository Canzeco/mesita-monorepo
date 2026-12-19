"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlainCard, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { Button } from "@/components/ui/config";
import { useT } from "@/i18n/useT";
import { handOverOrganization } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** An offer nobody has answered yet (MESITA-7447): the member it was made to
 *  accepts or declines; the owner can call it back. */
export function HandoverCard({ organizationId, name, to, toMe, canCancel, selling }: {
  organizationId: string;
  name: string;
  to: string;
  toMe: boolean;
  canCancel: boolean;
  selling: number;
}) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "accept" | "decline" | "cancel") {
    setBusy(action);
    setError(null);
    const r = await attempt(handOverOrganization(organizationId, { action }));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  return (
    <PlainCard title={toMe ? t("organization.offerTitle", { name }) : t("organization.offerWaiting", { name: to })}>
      <div className={cn("border-hairline flex flex-col gap-4 border-t text-sm", ROW_PAD)}>
        <p className="text-muted-foreground">
          {t(toMe ? "organization.offerBody" : "organization.offerWaitingBody")}
          {!toMe && selling > 0 ? ` ${t("organization.handSales", { places: selling })}` : null}
        </p>
        <div className="flex flex-wrap gap-2">
          {toMe ? (
            <>
              <Button pending={busy === "accept"} disabled={busy !== null} onClick={() => void act("accept")}>
                {t("organization.label.becomeOwner")}
              </Button>
              <Button tone="secondary" pending={busy === "decline"} disabled={busy !== null} onClick={() => void act("decline")}>
                {t("organization.label.decline")}
              </Button>
            </>
          ) : canCancel ? (
            <Button tone="secondary" pending={busy === "cancel"} disabled={busy !== null} onClick={() => void act("cancel")}>
              {t("organization.label.cancelOffer")}
            </Button>
          ) : null}
        </div>
        {error ? <p role="alert" className={ERROR_BOX_CLASS}>{error}</p> : null}
      </div>
    </PlainCard>
  );
}

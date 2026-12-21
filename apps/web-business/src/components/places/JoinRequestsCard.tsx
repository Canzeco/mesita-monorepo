"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlainCard, ROW_LINE, ROW_PILL, ROW_PILL_MAIN, RowCount } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { decideJoinRequest, type JoinRequest } from "@/lib/api/my-places";
import type { InviteRole } from "@/lib/api/team";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import { initialsOf } from "@/lib/initials";

/** People who proved they work at one of your places and ask to join its
 *  team (MESITA-7447; that place's only, MESITA-7554). They have no access
 *  until the owner accepts. Only what
 *  Mesita checked is shown: their Google email and how they proved it. */
export function JoinRequestsCard({ requests }: { requests: JoinRequest[] }) {
  const t = useT();
  const router = useRouter();
  const { language } = useLanguage();
  const [asking, setAsking] = useState<{ request: JoinRequest; role: InviteRole | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer() {
    if (!asking) return;
    const { request, role } = asking;
    setBusy(true);
    setError(null);
    const r = await attempt(decideJoinRequest(request.id, role));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setAsking(null);
    router.refresh();
  }

  const who = (r: JoinRequest) => r.email ?? t("general.label.unnamed");
  return (
    <PlainCard outside title={t("owner.label.requests")} sub={t("owner.requestsAbout")} right={<RowCount n={requests.length} />}>
      <ul className="divide-hairline divide-y">
        {requests.map((r) => (
          <li key={r.id} className={ROW_LINE}>
            <span aria-hidden className="bg-muted grid size-10 shrink-0 place-items-center rounded-full text-ds-subhead font-bold">
              {initialsOf(null, r.email)}
            </span>
            <div className="min-w-0 flex-[1_1_12rem]">
              <p className="text-ds-subhead font-semibold break-all">{who(r)}</p>
              <p className="text-muted-foreground">
                {t(`owner.proof_${r.method}`, { place: r.place ?? t("places.unnamed"), date: day(r.created_at, undefined, language) })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {([null, "viewer", "editor"] as const).map((role) => (
                <button
                  key={role ?? "decline"}
                  type="button"
                  className={role === "editor" ? ROW_PILL_MAIN : ROW_PILL}
                  onClick={() => {
                    setError(null);
                    setAsking({ request: r, role });
                  }}
                >
                  {t(role === "editor" ? "owner.label.acceptEditor" : role === "viewer" ? "owner.label.acceptViewer" : "owner.label.decline")}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        danger={asking?.role === null}
        title={asking ? t(asking.role ? "owner.acceptTitle" : "owner.declineTitle", { name: who(asking.request) }) : ""}
        body={
          <>
            {asking ? t(asking.role ? `general.teamRole_${asking.role}` : "owner.declineBody") : null}
            {asking?.role ? ` ${t("owner.acceptBody", { place: asking.request.place ?? t("places.unnamed") })}` : null}
          </>
        }
        confirmLabel={t(asking?.role === "editor" ? "owner.label.acceptEditor" : asking?.role ? "owner.label.acceptViewer" : "owner.label.decline")}
        busy={busy}
        error={error}
        onConfirm={() => void answer()}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { changeOrganizationTeam, type JoinRequest } from "@/lib/api/organization";
import type { InviteRole } from "@/lib/api/team";
import { attempt } from "@/lib/attempt";
import { day } from "@/lib/format";
import { cn } from "@/lib/utils";

/** People who proved they work at one of the places and ask to join
 *  (MESITA-7447). They have no access until the owner accepts. Only what
 *  Mesita checked is shown: their Google email and how they proved it. Accept
 *  says how many places they get: all of them, not only the one they proved
 *  (MESITA-7481). */
export function JoinRequestsCard({ organizationId, places, requests }: { organizationId: string; places: number; requests: JoinRequest[] }) {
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
    const r = await attempt(
      changeOrganizationTeam(organizationId, role ? { action: "accept", request_id: request.id, role } : { action: "decline", request_id: request.id }),
    );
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
    <PlainCard title={t("organization.label.requests")} sub={t("organization.requestsAbout")}>
      <ul className="divide-hairline border-hairline divide-y border-t">
        {requests.map((r) => (
          <li key={r.id} className={cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center", ROW_PAD)}>
            <div className="min-w-0 flex-1">
              <p className="font-medium break-all">{who(r)}</p>
              <p className="text-muted-foreground">
                {t(`organization.proof_${r.method}`, { place: r.place ?? t("places.unnamed"), date: day(r.created_at, undefined, language) })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["editor", "viewer", null] as const).map((role) => (
                <button
                  key={role ?? "decline"}
                  type="button"
                  className={ROW_ACTION_CLASS}
                  onClick={() => {
                    setError(null);
                    setAsking({ request: r, role });
                  }}
                >
                  {t(role === "editor" ? "organization.label.acceptEditor" : role === "viewer" ? "organization.label.acceptViewer" : "organization.label.decline")}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        danger={asking?.role === null}
        title={asking ? t(asking.role ? "organization.acceptTitle" : "organization.declineTitle", { name: who(asking.request) }) : ""}
        body={
          <>
            {asking ? t(asking.role ? `general.teamRole_${asking.role}` : "organization.declineBody") : null}
            {asking?.role ? ` ${t("organization.acceptBody", { n: places })}` : null}
          </>
        }
        confirmLabel={t(asking?.role === "editor" ? "organization.label.acceptEditor" : asking?.role ? "organization.label.acceptViewer" : "organization.label.decline")}
        busy={busy}
        error={error}
        onConfirm={() => void answer()}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}

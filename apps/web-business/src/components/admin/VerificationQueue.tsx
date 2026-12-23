"use client";

// "I run this place" requests, for Mesita staff (MESITA-3103), reports from
// the claim window included (MESITA-3155). Approve makes the guest the owner,
// or, when the place already has one, asks that owner to let them in
// (MESITA-7447), and closes the request in one call; Reject keeps a note the guest sees. The
// owner and editors (and Revoke) live in Settings' Team
// (MESITA-3157).
//
// The design pass (MESITA-5807): each request is one card that reads the same
// at 375 px and on a desktop: who asked and their role, when, how to reach
// them, their note in a quiet well, then the note to the guest and the kit's
// Approve (the main action) and Reject. No requests is the Monitor frame's
// empty line; a failed decision is an alert under the list.
//
// Approve hands over a place, so it asks first in the kit's ConfirmDialog,
// naming the person and the place; a refused approval stays in the dialog.
// The note goes only with Reject, as its placeholder says (MESITA-6022).

import { WarningCircleIcon, WhatsappLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { decideVerification, type PendingRequest } from "@/lib/api/verifications";
import { TagBox } from "@/components/place-manage/VoucherBadge";
import { MonitorEmpty } from "@/components/place-manage/MonitorFrame";
import { Button } from "@/components/ui/config";
import { ConfirmDialog, INPUT_BASE } from "@/components/ui/manage";
import { day } from "@/lib/format";
import { attempt } from "@/lib/attempt";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";

function Who({ name, phone, handle, member }: { name: string | null; phone: string | null; handle: string | null; member: string | null }) {
  return (
    <span className="text-muted-foreground text-ds-subhead break-words">
      {[name, phone, handle ? `@${handle}` : null, member ? `Member ${member}` : null].filter(Boolean).join(" · ") || "Unknown guest"}
    </span>
  );
}

// One place's claim requests, on its Admin page (MESITA-3143:
// Admin is only a place's; there is no cross-place queue).
export function VerificationQueue({ pending }: { pending: PendingRequest[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<PendingRequest | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);

  async function act(key: string, run: () => ReturnType<typeof decideVerification>) {
    setBusy(key);
    setError(null);
    const r = await attempt(run());
    setBusy(null);
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  async function approve(r: PendingRequest) {
    setBusy(`${r.id}:approve`);
    setApproveError(null);
    const res = await attempt(decideVerification({ requestId: r.id, decision: "approve" }));
    setBusy(null);
    if (!res.ok) return setApproveError(res.error);
    setAsking(null);
    router.refresh();
  }

  if (pending.length === 0) return <MonitorEmpty text="No requests waiting." />;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {pending.map((r) => (
          <li key={r.id} className="border-border flex min-w-0 flex-col gap-3 rounded-xl border p-4">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold break-words">{r.name}</span>
                <TagBox>{r.role}</TagBox>
              </div>
              <span className="text-muted-foreground text-ds-caption-1">Asked {day(r.created_at)}</span>
              <Who name={null} phone={r.phone} handle={r.instagram_handle} member={r.member_number} />
              {r.contact && !r.whatsapp_url ? (
                <span className="text-muted-foreground text-ds-subhead break-all">WhatsApp {r.contact}</span>
              ) : null}
              {r.contact && r.whatsapp_url ? (
                <a
                  href={r.whatsapp_url}
                  target="_blank"
                  rel="noreferrer"
                  className={`inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-md text-ds-subhead font-semibold break-all underline underline-offset-4 ${FOCUS_RING_CLASS}`}
                >
                  <WhatsappLogoIcon size={16} weight="fill" aria-hidden className="shrink-0" />
                  WhatsApp {r.contact}
                </a>
              ) : null}
              {r.note ? <p className="bg-muted/60 rounded-lg px-3 py-2 text-ds-subhead break-words">&ldquo;{r.note}&rdquo;</p> : null}
            </div>
            <input
              value={notes[r.id] ?? ""}
              onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
              maxLength={500}
              aria-label="Note to the guest"
              placeholder="Note to the guest (shown if you reject)"
              className={`${INPUT_BASE} h-10 w-full min-w-0 px-3`}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy !== null}
                pending={busy === `${r.id}:approve`}
                onClick={() => {
                  setApproveError(null);
                  setAsking(r);
                }}
              >
                Approve
              </Button>
              <Button
                tone="secondary"
                disabled={busy !== null}
                pending={busy === `${r.id}:reject`}
                onClick={() => void act(`${r.id}:reject`, () => decideVerification({ requestId: r.id, decision: "reject", note: notes[r.id] }))}
              >
                Reject
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg px-3 py-2 text-ds-subhead break-words">
          <WarningCircleIcon size={16} weight="fill" aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        open={asking !== null}
        title="Approve this request?"
        body={
          asking ? (
            <>
              <span className="text-foreground font-semibold">{asking.name}</span> ({asking.role}) works at{" "}
              <span className="text-foreground font-semibold">{asking.place_name ?? "this place"}</span> and becomes its owner. If it already has one, that owner is asked instead and nobody joins yet.
            </>
          ) : null
        }
        confirmLabel="Approve"
        busy={asking !== null && busy === `${asking.id}:approve`}
        error={approveError}
        onConfirm={() => {
          if (asking) void approve(asking);
        }}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}

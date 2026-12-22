"use client";

// Google ID (MESITA-7107): the Google listing this place is tied to, what
// staff must look at when Google changed it, and the IDs it had before. Staff
// set the right one here (business-place-google-id-set); Mesita changes it by
// itself only when there is no doubt (docs/updation/fast-update.md). The card
// asks for a new ID only when there is something to fix (MESITA-7715): a
// healthy place just reads, and Change ID opens the field. The
// phone's twin: apps/mobile/business/src/features/business/admin/google-id-card.tsx.

import { useState } from "react";
import { FingerprintIcon } from "@phosphor-icons/react/dist/ssr";
import { Loader2 } from "lucide-react";
import { forgetPlaceGoogleId, getPlaceAndRole, setPlaceGoogleId, type AdminPlace } from "../actions";
import { usePlaceContext } from "../PlaceContext";
import { ConfirmDialog, CopyIdButton, INPUT_BASE, OpenLink, ReadField, SectionCard } from "@/components/ui/manage";
import { attempt } from "@/lib/attempt";
import { formatAbsoluteUtc } from "@/lib/format";
import { cn } from "@/lib/utils";

type GoogleId = {
  past?: { id: string; retired_at: string }[];
  confirmed_at?: string | null;
  problem?: "gone" | "moved" | "taken" | null;
  problem_at?: string | null;
  candidate?: string | null;
  held_by?: { id: string; name: string } | null;
};

const mapsHref = (id: string) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`;

function problemWords(g: GoogleId): string | null {
  switch (g.problem) {
    case "gone":
      return "Google no longer knows this ID, and no single listing matches this place. Find it on Google and set its new ID.";
    case "moved":
      return "Google says this business moved to another listing. If it is the same business, use the new ID.";
    case "taken":
      return `Google's new ID for this place already belongs to ${g.held_by?.name ?? "another Mesita place"}. They are probably the same place twice. If this is the good one, disable the other, then set the new ID here; if not, disable this one.`;
    default:
      return null;
  }
}

export function GoogleIdCard({ place }: { place: AdminPlace }) {
  const { setPlace } = usePlaceContext();
  const raw = (place as Record<string, unknown>).google_id;
  const read = raw && typeof raw === "object" ? (raw as GoogleId) : null;
  const g = read ?? {};
  const current = typeof place.google_place_id === "string" ? place.google_place_id : "";
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const next = (typed ?? (g.candidate ?? "")).trim();
  const problem = problemWords(g);
  const asking = changing || Boolean(problem) || Boolean(g.candidate) || !current;

  async function save() {
    setBusy(true);
    setNote(null);
    const r = await attempt(setPlaceGoogleId(place.id, next));
    if (r.ok) {
      setTyped("");
      setChanging(false);
      const fresh = await attempt(getPlaceAndRole(place.id));
      if (fresh.ok) setPlace(fresh.data.place);
    }
    setBusy(false);
    setNote(
      !r.ok
        ? { ok: false, text: r.error ?? "Something went wrong" }
        : r.data.updated
          ? { ok: true, text: "Saved, and updated from Google." }
          : { ok: false, text: `Saved, but the update from Google failed: ${r.data.updateError ?? "try Fast Update"}` },
    );
  }

  async function forget(id: string) {
    setBusy(true);
    setNote(null);
    const r = await attempt(forgetPlaceGoogleId(place.id, id));
    if (r.ok) {
      const fresh = await attempt(getPlaceAndRole(place.id));
      if (fresh.ok) setPlace(fresh.data.place);
    }
    setBusy(false);
    setForgetting(null);
    setNote(r.ok ? { ok: true, text: "Forgotten. Another place can have that ID now." } : { ok: false, text: r.error ?? "Something went wrong" });
  }

  return (
    <SectionCard
      icon={<FingerprintIcon size={20} />}
      title="Google ID"
      subtitle={g.confirmed_at ? `Google confirmed it ${formatAbsoluteUtc(g.confirmed_at)}.` : "The Google listing this place is tied to."}
    >
      <div className="mt-5 flex flex-col gap-4">
        {problem ? <p className="text-destructive type-body font-medium">{problem}</p> : null}
        {!read ? <p className="text-destructive type-body">The ID&apos;s history didn&apos;t load.</p> : null}
        <ReadField label="Current" trailing={current ? <><CopyIdButton id={current} /><OpenLink href={mapsHref(current)} /></> : null}>
          <span className="min-w-0 font-mono text-ds-caption-1 break-all">{current || "None"}</span>
        </ReadField>
        {asking ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && next) void save();
            }}
          >
            <label htmlFor="google-id-new" className="text-foreground/90 type-body font-medium">New ID</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="google-id-new"
                value={typed ?? next}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="ChIJ…"
                autoComplete="off"
                spellCheck={false}
                className={cn(INPUT_BASE, "h-11 min-w-48 flex-1 px-4 font-mono text-ds-callout sm:text-ds-subhead")}
              />
              {next && next !== current ? <OpenLink href={mapsHref(next)} /> : null}
              <button
                type="submit"
                disabled={busy || !next || next === current}
                className="bg-action-business text-action-business-foreground inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-ds-subhead font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
                {busy ? "Saving…" : "Use this ID"}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="text-muted-foreground type-label self-start underline underline-offset-4"
          >
            Change ID
          </button>
        )}
        {note ? (
          <p className={cn("type-label", note.ok ? "text-muted-foreground" : "text-destructive")} aria-live="polite">
            {note.text}
          </p>
        ) : null}
        {g.past?.length ? (
          <ReadField label="Before">
            <ul className="flex min-w-0 flex-col gap-1">
              {g.past.map((p) => (
                <li key={p.id} className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-ds-caption-1 break-all">
                  {p.id} · until {formatAbsoluteUtc(p.retired_at)}
                  <button type="button" disabled={busy} onClick={() => setForgetting(p.id)} className="font-sans underline underline-offset-4 disabled:opacity-40">
                    Forget
                  </button>
                </li>
              ))}
            </ul>
          </ReadField>
        ) : null}
      </div>
      <ConfirmDialog
        open={forgetting !== null}
        title="Forget this ID?"
        danger
        busy={busy}
        confirmLabel="Forget"
        body={<p>Only if it was never this place&apos;s. Another place can have it then, and it stops opening this one.</p>}
        onConfirm={() => forgetting && void forget(forgetting)}
        onCancel={() => setForgetting(null)}
      />
    </SectionCard>
  );
}

"use client";

// Special actions (Pato, MESITA-3159: "Enrich, Update Google, Update
// Reviews, Enable, Disable… edit is too vague"). Enable and Disable read
// Show and Hide since MESITA-7698: the Place state they write reads Live or
// Hidden, and the words come from place-boxes.ts. The five writes Mesita
// staff run on one place, one row each, one button each; Enrich, Update
// Google and Update Reviews read Rebuild (MESITA-6926), Fast Update and
// Deep Update on screen:
//
//   Rebuild         the whole build again (business-place-enrich)
//   Fast Update     Google's factuals, never the photos, pins kept
//                   (business-place-google-update); also runs by itself
//                   every N clicks (admin › Uprich)
//   Deep Update     the Reviews Sync: Google stars, the Apify review list,
//                   Instagram and Facebook followers
//                   (admin-place-reviews-reload, source "sync"); also
//                   every N clicks, far less often
//   Show            guests see the place, places.state (business-place-listed-set)
//   Hide            guests do not; confirmed first
//
// Show and Hide are two actions, never one toggle (Pato, MESITA-7464):
// a row and a button each, neither greyed out by the place's state. The
// server writes nothing when the place is already there.
//
// No Upgrade row: Mesita gives no Premier (MESITA-3938, Pato: "They do need
// to pay"). Premier comes from the place's plan or a guest's bought Upgrade.
//
// The states these change are drawn read-only in Profile States, Reviews
// States and Enrichment.

import { useState } from "react";
import { LightningIcon } from "@phosphor-icons/react/dist/ssr";
import { Loader2 } from "lucide-react";
import { enrichPlace, getPlaceAndRole, reloadPlaceReviews, setPlaceListed, updatePlaceGoogle, type AdminPlace } from "../actions";
import { isRebuilding, listedFromState } from "../place-header-state";
import { isEnrichedPlace } from "@/lib/place-enriched";
import { PLACE_VERB, PLACE_WORD } from "@mesita/place-profile/lib/place-boxes";
import { ConfirmDialog, SectionCard } from "@/components/ui/manage";
import { usePlaceContext } from "../PlaceContext";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

type Key = "enrich" | "google" | "reviews" | "show" | "hide";
type Note = { key: Key; ok: boolean; text: string };

const BUTTON =
  "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-ds-caption-1 font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY = `${BUTTON} bg-action-business text-action-business-foreground hover:opacity-90`;
const QUIET = `${BUTTON} border-border border hover:bg-muted`;

function Row({
  name,
  detail,
  note,
  children,
}: {
  name: string;
  detail: string;
  note: Note | null;
  children: React.ReactNode;
}) {
  return (
    <div
      className="border-border/60 flex items-start justify-between gap-4 border-b py-4 first:pt-0 last:border-b-0 last:pb-0"
    >
      <div className="min-w-0">
        <span className="text-foreground/90 type-body font-medium">{name}</span>
        <p className="text-foreground/70 mt-1 type-label font-medium">{detail}</p>
        {note ? (
          <p className={cn("mt-2 type-label", note.ok ? "text-muted-foreground" : "text-destructive")} aria-live="polite">
            {note.text}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

export function SpecialActionsCard({ place }: { place: AdminPlace }) {
  const { setPlace } = usePlaceContext();
  const [busy, setBusy] = useState<Key | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const [confirmEnrich, setConfirmEnrich] = useState(false);
  // A Rebuild this card started stays started: the button stays disabled
  // until the card remounts, whatever the refreshed place says (MESITA-6030).
  const [enrichStarted, setEnrichStarted] = useState(false);

  const rebuilding =
    enrichStarted ||
    isRebuilding({ content_state: typeof place.content_state === "string" ? place.content_state : null, last_enriched_at: null });
  const hasGoogle = typeof place.google_place_id === "string" && place.google_place_id.trim() !== "";
  const noteFor = (key: Key) => (note?.key === key ? note : null);

  async function run(key: Key, fn: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(key);
    setNote(null);
    const r = await attempt(fn());
    if (r.ok && key === "enrich") setEnrichStarted(true);
    // Read the place again so every card shows what the action wrote, not
    // the row from before it (MESITA-6030). A failed read keeps the old row.
    if (r.ok) await refresh();
    setBusy(null);
    setNote(r.ok ? { key, ok: true, text: done } : { key, ok: false, text: r.error ?? "Something went wrong" });
  }

  async function refresh() {
    const fresh = await attempt(getPlaceAndRole(place.id));
    if (fresh.ok) setPlace(fresh.data.place);
  }

  function startEnrich() {
    setConfirmEnrich(false);
    void run("enrich", () => enrichPlace(place.id), "Started. The profile is replaced once the run finishes.");
  }

  const label = (key: Key, idle: string, working: string) =>
    busy === key ? (
      <>
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> {working}
      </>
    ) : (
      idle
    );

  function setListed(next: boolean) {
    const key: Key = next ? "show" : "hide";
    const already = listedFromState(place.state) === next;
    setBusy(key);
    setNote(null);
    void attempt(setPlaceListed(place.id, next)).then((r) => {
      setBusy(null);
      setConfirmHide(false);
      if (!r.ok) return setNote({ key, ok: false, text: r.error });
      setPlace((prev) => ({ ...prev, ...r.data }));
      setNote({ key, ok: true, text: already ? `Already ${next ? PLACE_WORD.live : PLACE_WORD.hidden}.` : next ? `${PLACE_WORD.live}. Guests can find it again.` : `${PLACE_WORD.hidden}. Guests no longer see it.` });
    });
  }

  return (
    <SectionCard icon={<LightningIcon size={20} />} title="Special actions">
      <div className="mt-5 flex flex-col">
        <Row name="Rebuild" detail="The whole build again: links, reviews, photos and the presentation. Replaces what it finds." note={noteFor("enrich")}>
          <button
            type="button"
            disabled={busy !== null || rebuilding || !hasGoogle}
            onClick={() => (isEnrichedPlace(place) ? setConfirmEnrich(true) : startEnrich())}
            className={PRIMARY}
          >
            {rebuilding ? "Rebuilding…" : label("enrich", "Rebuild", "Starting…")}
          </button>
        </Row>
        <Row
          name="Fast Update"
          detail="Google's facts, the name included. Never touches the photos or Mesita's own text or categories. Keeps pinned fields. Also runs by itself every N clicks."
          note={noteFor("google")}
        >
          <button
            type="button"
            disabled={busy !== null || !hasGoogle}
            onClick={() => void run("google", () => updatePlaceGoogle(place.id), "Updated from Google.")}
            className={QUIET}
          >
            {label("google", "Fast Update", "Updating…")}
          </button>
        </Row>
        <Row
          name="Deep Update"
          detail="Google stars, up to 100 Google reviews (Apify), Instagram and Facebook followers. Also runs by itself every N clicks, less often."
          note={noteFor("reviews")}
        >
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("reviews", () => reloadPlaceReviews(place.id, "sync"), "Reviews updated.")}
            className={QUIET}
          >
            {label("reviews", "Deep Update", "Updating…")}
          </button>
        </Row>
        <Row name={PLACE_VERB.show.label} detail={PLACE_VERB.show.line} note={noteFor("show")}>
          <button type="button" disabled={busy !== null} onClick={() => setListed(true)} className={QUIET}>
            {label("show", PLACE_VERB.show.label, PLACE_VERB.show.doing)}
          </button>
        </Row>
        <Row name={PLACE_VERB.hide.label} detail={PLACE_VERB.hide.line} note={noteFor("hide")}>
          <button type="button" disabled={busy !== null} onClick={() => setConfirmHide(true)} className={QUIET}>
            {label("hide", PLACE_VERB.hide.label, PLACE_VERB.hide.doing)}
          </button>
        </Row>
      </div>

      <ConfirmDialog
        open={confirmEnrich}
        title="Rebuild this place?"
        confirmLabel="Rebuild"
        body={<p>This place is already built. A new run replaces what it finds.</p>}
        onConfirm={startEnrich}
        onCancel={() => setConfirmEnrich(false)}
      />
      <ConfirmDialog
        open={confirmHide}
        title={`${PLACE_VERB.hide.label} this place?`}
        danger
        busy={busy === "hide"}
        confirmLabel={PLACE_VERB.hide.label}
        body={
          <p>
            Guests stop finding {place.name} everywhere at once — browse, search, and any link already shared. Tickets and history are
            untouched, and you can show it again whenever you want.
          </p>
        }
        onConfirm={() => setListed(false)}
        onCancel={() => setConfirmHide(false)}
      />
    </SectionCard>
  );
}

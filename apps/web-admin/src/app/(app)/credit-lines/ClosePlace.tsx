"use client";

// Approvals › All places, Close place (MESITA-5735, Pato 2026-12-04, Genesis A5
// point 25): behind a confirm that names the amount owed and needs a note, it
// calls admin-place-close (MESITA-5579): the closed stamp and both switches off
// in one transaction. No money moves.
//
// Reopen (MESITA-5906): a closed place stays closed. Its switches are off and
// cannot be turned on (the server refuses place_closed) until Reopen, behind a
// confirm with a required note, calls admin-place-reopen: the closure is
// cleared and both switches stay off; Admin turns each back on afterwards.

import { useState } from "react";
import { Button, ConfirmDialog, TextAreaField } from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import { closePlace, type PlaceClosed, reopenPlace } from "./actions";

/** What closing does, as the confirm says it (the issue's words). */
export const CLOSE_DOES = "The place is hidden from guests, and voucher sales and Pay Bill stop at once. Guests keep their credits, and nothing is charged or refunded.";

/** The close confirm's first line: the place and what it owes today. */
export function closeOwesText(placeName: string, outstandingCents: number, currency: string): string {
  return `${placeName} owes Mesita ${money(outstandingCents, currency)} today: the credit its guests hold there, at face value.`;
}

/** Why the close cannot be sent yet, or null: the server refuses one without
 *  a note (note_required), and this says so before the click reaches it. */
export function closeNoteRefusal(note: string): string | null {
  return note.trim() ? null : "Write a note saying why the place is closed.";
}

/** What reopening does, as the confirm says it (MESITA-5906). */
const REOPEN_DOES = "The place is no longer closed. It stays hidden, and voucher sales and Pay Bill stay off: switch each back on afterwards.";

/** Why the reopen cannot be sent yet, or null: the server refuses one
 *  without a note (note_required). */
function reopenNoteRefusal(note: string): string | null {
  return note.trim() ? null : "Write a note saying why the place reopens.";
}

/** "Closed Dec 4, 2026 by pato@mesita.app": the closer only where stored. */
function closedStampText(closed: PlaceClosed): string {
  return `Closed ${formatShortDate(closed.at)}${closed.by_email ? ` by ${closed.by_email}` : ""}`;
}

/**
 * Close place (MESITA-5735): one confirm naming the place, what it owes and
 * what closing does, with a required note. A closed place reads who closed it
 * and when, with the note, instead.
 */
export function ClosePlace({
  placeId,
  placeName,
  outstandingCents,
  currency,
  closed,
  onChanged,
}: {
  placeId: string;
  placeName: string;
  outstandingCents: number;
  currency: string;
  closed: PlaceClosed | null;
  onChanged: (message: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (closed) {
    const reopen = async () => {
      const refusal = reopenNoteRefusal(note);
      if (refusal) return setError(refusal);
      setError(null);
      setBusy(true);
      try {
        const r = await reopenPlace(placeId, note.trim());
        if (!r.ok) return setError(r.error);
        setAsking(false);
        setNote("");
        await onChanged(`${placeName} is reopened. It is still hidden, and voucher sales and Pay Bill are still off: switch each back on when ready.`);
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="flex flex-col gap-ds-sm">
        <div className="text-ds-muted max-w-[260px] text-ds-caption-1 break-words">
          <div className="text-ds-ink font-semibold">{closedStampText(closed)}</div>
          {closed.note ? <div>{closed.note}</div> : null}
        </div>
        <div>
          <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking(true); }}>Reopen</Button>
        </div>
        <ConfirmDialog
          open={asking}
          busy={busy}
          error={error}
          title={`Reopen ${placeName}?`}
          body={
            <div className="flex flex-col gap-ds-sm text-ds-subhead">
              <p>{REOPEN_DOES}</p>
              <TextAreaField label="Note (why Mesita reopens the place)" rows={3} maxLength={500} value={note} onChange={setNote} />
            </div>
          }
          confirmLabel="Reopen"
          onConfirm={reopen}
          onCancel={() => setAsking(false)}
        />
      </div>
    );
  }

  const confirm = async () => {
    const refusal = closeNoteRefusal(note);
    if (refusal) return setError(refusal);
    setError(null);
    setBusy(true);
    try {
      const r = await closePlace(placeId, note.trim());
      if (!r.ok) return setError(r.error);
      setAsking(false);
      setNote("");
      await onChanged(`${placeName} is closed and hidden. Voucher sales and Pay Bill stopped.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button tone="secondary" size="sm" onClick={() => { setError(null); setNote(""); setAsking(true); }}>Close place</Button>
      <ConfirmDialog
        open={asking}
        busy={busy}
        error={error}
        danger
        title={`Close ${placeName}?`}
        body={
          <div className="flex flex-col gap-ds-sm text-ds-subhead">
            <p>{closeOwesText(placeName, outstandingCents, currency)}</p>
            <p>{CLOSE_DOES}</p>
            <TextAreaField label="Note (why Mesita closes the place)" rows={3} maxLength={500} value={note} onChange={setNote} />
          </div>
        }
        confirmLabel="Close place"
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

"use client";

// Single Place › Find › a row's Create, and a Google-only row's name under
// Create-on-open: this page's Adds (Google Place ID → Mesita id) and the
// rows' notes.

import { useState } from "react";
import { createPlaceFromGooglePlaceId } from "@/app/(app)/manage-multiple/actions";
import type { FindRow } from "./find-results";
import type { RowNote } from "./FindActionCell";

export function useRowCreates({
  isBusy,
  open,
  placeCreated,
}: {
  isBusy: boolean;
  open: (placeId: string) => void;
  placeCreated: () => void;
}) {
  const [added, setAdded] = useState<ReadonlyMap<string, string>>(new Map());
  const [rowNotes, setRowNotes] = useState<Record<string, RowNote>>({});

  /** A row's Create mints the place in place and leaves the table up, so one
   *  search can create several; the row then opens the place. Create builds
   *  the basic profile only: it never enriches. */
  async function addRow(row: FindRow) {
    const googleId = row.googleId;
    if (!googleId || rowNotes[googleId]?.state === "running") return;
    setRowNotes((n) => ({ ...n, [googleId]: { state: "running", text: "Creating…" } }));
    let rowNote: RowNote;
    try {
      const r = await createPlaceFromGooglePlaceId(googleId);
      if (r.ok) {
        setAdded((m) => new Map(m).set(googleId, r.placeId));
        if (!r.alreadyExisted) placeCreated();
        rowNote = {
          state: r.alreadyExisted ? "existed" : "ok",
          text: r.alreadyExisted ? "Already on Mesita" : "Created · building",
        };
      } else {
        rowNote = { state: "error", text: r.error };
      }
    } catch (err) {
      rowNote = { state: "error", text: err instanceof Error ? err.message : "Unexpected error" };
    }
    setRowNotes((n) => ({ ...n, [googleId]: rowNote }));
  }

  /** With Create-on-open on (Settings › Places › Creation), a Google-only row's
   *  name creates the place and opens it, the way a guest's tap does
   *  (MESITA-2298). The EF re-checks the switch. */
  async function openGoogleRow(row: FindRow) {
    const googleId = row.googleId;
    if (!googleId || isBusy || rowNotes[googleId]?.state === "running") return;
    setRowNotes((n) => ({ ...n, [googleId]: { state: "running", text: "Opening…" } }));
    let rowNote: RowNote;
    let openId: string | null = null;
    try {
      const r = await createPlaceFromGooglePlaceId(googleId, { onOpen: true });
      if (r.ok) {
        setAdded((m) => new Map(m).set(googleId, r.placeId));
        if (!r.alreadyExisted) placeCreated();
        openId = r.placeId;
        rowNote = {
          state: r.alreadyExisted ? "existed" : "ok",
          text: r.alreadyExisted ? "Already on Mesita" : "Created · building",
        };
      } else {
        rowNote = { state: "error", text: r.error };
      }
    } catch (err) {
      rowNote = { state: "error", text: err instanceof Error ? err.message : "Unexpected error" };
    }
    setRowNotes((n) => ({ ...n, [googleId]: rowNote }));
    if (openId) open(openId);
  }

  return { added, rowNotes, setRowNotes, addRow, openGoogleRow };
}

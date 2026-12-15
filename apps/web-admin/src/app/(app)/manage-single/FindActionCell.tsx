"use client";

// Single Place › Find › the action at the row end: Open · Rebuild on a held
// row, Create on a Google-only one, and the row's note under it.

import { Plus } from "lucide-react";
import { StateIcon, type BatchRowState } from "@/app/(app)/manage-multiple/StateIcon";
import { Button } from "@/components/admin-ui";
import type { FindRow } from "./find-results";

export type RowNote = { state: BatchRowState; text: string };

export function ActionCell({
  row,
  note,
  phase,
  enrichError,
  disabled,
  onOpen,
  onAdd,
  onEnrich,
}: {
  row: FindRow;
  note: RowNote | undefined;
  phase: "idle" | "starting" | "enriching";
  enrichError: string | undefined;
  disabled: boolean;
  onOpen: (row: FindRow) => void;
  onAdd: (row: FindRow) => void;
  onEnrich?: (row: FindRow) => void;
}) {
  const adding = note?.state === "running";
  return (
    <div className="flex flex-col items-end gap-1.5">
      {row.held ? (
        /* decision: Pato (2026-10-17, MESITA-2320) — Open · Rebuild (was Enrich) on one line, one pill style. */
        <span className="inline-flex flex-nowrap items-center justify-end gap-1.5">
          <Button tone="secondary" size="sm" onClick={() => onOpen(row)} disabled={disabled} aria-label={`Open ${row.name}`}>
            Open
          </Button>
          {row.mesitaId ? (
            phase === "idle" ? (
              <Button
                tone="secondary"
                size="sm"
                onClick={() => onEnrich?.(row)}
                disabled={disabled}
                aria-label={`Rebuild ${row.name}`}
              >
                Rebuild
              </Button>
            ) : (
              <Button
                tone="secondary"
                size="sm"
                pending
                aria-busy="true"
                aria-label={phase === "starting" ? `Starting ${row.name}` : `Rebuilding ${row.name}`}
              >
                {phase === "starting" ? "Starting…" : "Rebuilding"}
              </Button>
            )
          ) : null}
        </span>
      ) : row.googleId ? (
        <Button
          tone="secondary"
          size="sm"
          onClick={() => onAdd(row)}
          disabled={disabled}
          pending={adding}
          icon={<Plus className="h-3 w-3" aria-hidden="true" />}
          aria-label={`Create ${row.name} on Mesita`}
        >
          {adding ? "Creating…" : "Create"}
        </Button>
      ) : null}
      <span aria-live="polite" className="max-w-56 break-words">
        {phase === "idle" && enrichError ? (
          <span className="inline-flex items-center gap-1.5 text-left type-label text-destructive">
            <StateIcon state="error" />
            <span>{enrichError}</span>
          </span>
        ) : null}
        {note && note.state !== "running" ? (
          <span
            className={
              "inline-flex items-center gap-1.5 text-left type-label " +
              (note.state === "error" ? "text-destructive" : "text-muted-foreground")
            }
          >
            <StateIcon state={note.state} />
            <span>{note.text}</span>
          </span>
        ) : null}
      </span>
    </div>
  );
}

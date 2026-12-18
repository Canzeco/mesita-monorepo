"use client";

// What can be done to the places in Actions (250 a run at most). A button asks its question in this
// same bar; only Fast Update, which is free, runs at once.

import { useState } from "react";
import { Button, TextField } from "@/components/admin-ui";
import { MAX_GOOGLE_PLACE_IDS } from "./google-place-ids";
import type { ListRow } from "./list-rows";
import { ACTION_LABEL, actionsFor, targetsOf, type CrenupAction } from "./pipeline";
import { mayRun, placesWord, runConfirm } from "./run-places";

export function ActionBar({
  picked,
  running,
  onRun,
  onClear,
}: {
  picked: readonly ListRow[];
  running: CrenupAction | null;
  onRun: (action: CrenupAction, rows: ListRow[]) => void;
  onClear: () => void;
}) {
  const [asking, setAsking] = useState<CrenupAction | null>(null);
  const [typed, setTyped] = useState("");
  const actions = actionsFor(picked);
  // A pick that changed under the question may no longer allow it.
  const ask = asking && actions.includes(asking) ? asking : null;
  const targets = ask ? targetsOf(ask, picked) : [];
  const question = ask ? runConfirm(ask, targets.length) : null;

  if (ask && question && !running) {
    return (
      <form
        className="flex w-full flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mayRun(ask, targets.length, { typed })) return;
          setAsking(null);
          onRun(ask, targets);
        }}
      >
        <p className="min-w-0 flex-1 basis-64 text-sm" role="alert">
          <span className="font-semibold">{question.title}</span>{" "}
          <span className="text-muted-foreground">{question.body}</span>
        </p>
        {question.typed ? (
          <TextField
            aria-label={`Type ${question.typed} to ${ACTION_LABEL[ask].toLowerCase()}`}
            placeholder={`Type ${question.typed}`}
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            onChange={setTyped}
            className="w-32"
          />
        ) : null}
        <Button tone="secondary" autoFocus onClick={() => setAsking(null)}>
          Cancel
        </Button>
        <Button type="submit" tone={ask === "delete" ? "danger" : "primary"} disabled={!mayRun(ask, targets.length, { typed })}>
          {ACTION_LABEL[ask]} {targets.length}
        </Button>
      </form>
    );
  }

  const tooMany = picked.length > MAX_GOOGLE_PLACE_IDS;
  const mixed = actions.includes("create") && actions.length > 1;
  return (
    <>
      <span className="text-sm font-semibold tabular-nums">{placesWord(picked.length)}</span>
      <Button tone="ghost" size="sm" disabled={running !== null} onClick={onClear}>
        Clear
      </Button>
      {tooMany ? (
        <span className="text-destructive text-sm">{MAX_GOOGLE_PLACE_IDS} at most in one run</span>
      ) : null}
      <span className="flex flex-wrap gap-2 sm:ml-auto">
        {actions.map((action, i) => (
          <Button
            key={action}
            tone={i === 0 ? "primary" : action === "delete" ? "danger-ghost" : "secondary"}
            pending={running === action}
            disabled={running !== null || tooMany}
            onClick={() => {
              const rows = targetsOf(action, picked);
              if (mayRun(action, rows.length, null)) return onRun(action, rows);
              setTyped("");
              setAsking(action);
            }}
          >
            {ACTION_LABEL[action]}
            {mixed && i < 2 ? ` ${targetsOf(action, picked).length}` : ""}
          </Button>
        ))}
      </span>
    </>
  );
}

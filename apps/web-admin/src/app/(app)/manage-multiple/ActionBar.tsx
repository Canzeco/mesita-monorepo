"use client";

// What can be done to the places in Actions (250 a run at most). A button
// asks its question in this same bar; only Fast Update, which is free, runs at
// once. All seven buttons
// are always there in one color (MESITA-7408). When no place can take the
// action there is nothing to ask: the run marks each place with its reason.

import { useState } from "react";
import { Button, TextField } from "@/components/admin-ui";
import { ACTION_LABEL, ACTIONS, type CrenupAction } from "./pipeline";
import { mayRun, placesWord, runConfirm } from "./run-places";

export function ActionBar({
  count,
  plan,
  running,
  onRun,
  onClear,
}: {
  /** Places in the box. */
  count: number;
  /** How many places a press would take, and how many it would refuse. */
  plan: (action: CrenupAction) => { targets: readonly unknown[]; refused: readonly unknown[] };
  running: CrenupAction | null;
  onRun: (action: CrenupAction) => void;
  onClear: () => void;
}) {
  const [ask, setAsk] = useState<CrenupAction | null>(null);
  const [typed, setTyped] = useState("");
  const planned = ask ? plan(ask) : null;
  const n = planned?.targets.length ?? 0;
  const no = planned?.refused.length ?? 0;
  // The places may have changed under the question: with none left, no question.
  const question = ask && n > 0 ? runConfirm(ask, n) : null;

  if (ask && question && !running) {
    return (
      <form
        className="flex w-full flex-wrap items-center gap-ds-md"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mayRun(ask, n, { typed })) return;
          setAsk(null);
          onRun(ask);
        }}
      >
        <p className="min-w-0 flex-1 basis-64 text-ds-subhead" role="alert">
          <span className="font-semibold">{question.title}</span>{" "}
          <span className="text-ds-muted">{question.body}</span>
          {no > 0 ? <span className="text-ds-danger"> {no === 1 ? "1 other cannot" : `${no} others cannot`} and will say why.</span> : null}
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
        <Button tone="secondary" autoFocus onClick={() => setAsk(null)}>
          Cancel
        </Button>
        <Button type="submit" disabled={!mayRun(ask, n, { typed })}>
          {ACTION_LABEL[ask]} {n}
        </Button>
      </form>
    );
  }

  return (
    <>
      <span className="text-ds-subhead font-semibold tabular-nums">{placesWord(count)}</span>
      <Button tone="ghost" size="sm" disabled={running !== null} onClick={onClear}>
        Clear
      </Button>
      <span className="flex flex-wrap gap-ds-sm sm:ml-auto">
        {ACTIONS.map((action) => (
          <Button
            key={action}
            tone="secondary"
            pending={running === action}
            disabled={running !== null}
            onClick={() => {
              const takes = plan(action).targets.length;
              if (takes === 0 || mayRun(action, takes, null)) return onRun(action);
              setTyped("");
              setAsk(action);
            }}
          >
            {ACTION_LABEL[action]}
          </Button>
        ))}
      </span>
    </>
  );
}

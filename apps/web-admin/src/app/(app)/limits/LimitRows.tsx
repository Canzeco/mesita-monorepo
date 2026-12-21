"use client";

// One row per limit: its name, its number and its switch. The Limits page
// and Reservations' Limits are this table.

import { Chip, NumberCell, Switch } from "@/components/admin-ui";
import { windowLabel } from "./limits-format";

export type LimitRow = {
  key: string;
  name: string;
  max: number | null;
  ceiling: number;
  /** "hour", "calendar month". */
  per: string;
  /** Null when the limit has no switch: it always applies. */
  enabled: boolean | null;
  onMax: (v: number) => void;
  onEnabled?: (on: boolean) => void;
};

/** A limit's window in words ("day", "30 days"); the server names the ones that are not rolling. */
export const perOf = (l: { window?: string | null; window_seconds: number | null }) => l.window ?? windowLabel(l.window_seconds).replace(/^1 /, "");

export function LimitRows({ rows, off }: { rows: readonly LimitRow[]; off: boolean }) {
  return (
    <div role="table" aria-label="Limits">
      <div role="rowgroup">
        <div
          role="row"
          className="text-ds-muted text-ds-caption-2 border-ds-separator hidden gap-ds-lg border-b pb-ds-sm font-semibold lg:grid lg:grid-cols-[minmax(0,1fr)_18rem_7rem]"
        >
          <span role="columnheader">Limit</span>
          <span role="columnheader">Number</span>
          <span role="columnheader">On</span>
        </div>
      </div>
      <div role="rowgroup" className="divide-ds-separator flex flex-col divide-y">
        {rows.map((l) => (
          <div
            role="row"
            key={l.key}
            data-limit={l.key}
            className="grid min-w-0 grid-cols-1 gap-ds-md py-ds-lg text-ds-subhead first:pt-ds-md last:pb-0 lg:grid-cols-[minmax(0,1fr)_18rem_7rem] lg:items-center lg:gap-ds-lg"
          >
            <p role="cell" className="min-w-0 font-semibold break-words">
              {l.name}
            </p>
            <div role="cell" className="flex items-center gap-ds-sm">
              {l.max == null ? (
                <Chip tone="warning">Not set up</Chip>
              ) : (
                <NumberCell ariaLabel={`${l.name}, number`} value={l.max} min={1} max={l.ceiling} onChange={l.onMax} disabled={off} className="max-w-32" />
              )}
              <span className="text-ds-muted whitespace-nowrap">per {l.per}</span>
            </div>
            <div role="cell" className="flex items-center gap-ds-sm">
              {l.enabled == null || !l.onEnabled ? (
                <span className="text-ds-muted">Always on</span>
              ) : (
                <>
                  <Switch label={`${l.name}, on`} checked={l.enabled} onCheckedChange={l.onEnabled} disabled={off} />
                  <span className="text-ds-muted">{l.enabled ? "On" : "Off"}</span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

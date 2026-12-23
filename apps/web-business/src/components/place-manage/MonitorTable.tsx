// One Monitor table (MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO BE A
// TABLE … vouchers … gifts … visits too"). A header row, hairline rows,
// figures right-aligned. On a phone the table scrolls sideways inside its
// card with a visible thin scrollbar; the guest column stays put on the left.
// Columns come from lib/monitor-columns.ts, which the CSV export reads too.
// The whole row opens its modal (MESITA-5379); no cell links: a click
// anywhere on the row opens it, and the guest cell holds the real <button>
// a keyboard reaches, so the row stays a table row (MESITA-6030).
// MESITA-6549: every Monitor page's one table; its status box is the last
// column, at the right.
// MESITA-6550 (Pato: "business app is also mobile"): below `lg` the table is
// one card of rows instead, so nothing scrolls sideways on a phone: the face
// and name with a grey sub-line on the left, the main amount and its status
// box on the right, every other column a label-and-value line under the row,
// indented to the name. Each column's `phone` says where it goes.

import { INK, type Column } from "@/lib/monitor-columns";
import { cn } from "@/lib/utils";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { StatusBox } from "./VoucherBadge";
import { FRESH_ROW } from "@/lib/realtime/live-merge";
import { useLanguage } from "@/i18n/useT";
import { OPENS } from "./RowModal";

/** The status column: the one with a ticket colour, else the one named Status. */
function statusColumn<R>(columns: Column<R>[]): Column<R> | undefined {
  return columns.find((c) => c.tone) ?? columns.find((c) => c.id === "status");
}

/** The phone row's amount on the right: the column marked `main`, else the
 *  last numeric one. */
function mainColumn<R>(columns: Column<R>[]): Column<R> | undefined {
  return columns.find((c) => c.phone === "main") ?? [...columns].reverse().find((c) => c.numeric);
}

const CELL = "px-3 py-4 text-ds-subhead whitespace-nowrap first:pl-6 last:pr-6";
const STICKY = "bg-card sticky left-0 z-10";

/** Consecutive columns with the same group, for the header above them. */
function groupRuns<R>(columns: Column<R>[]): { group: string | null; span: number }[] {
  const runs: { group: string | null; span: number }[] = [];
  for (const c of columns) {
    const g = c.group ?? null;
    const last = runs[runs.length - 1];
    if (last && last.group === g) last.span++;
    else runs.push({ group: g, span: 1 });
  }
  return runs;
}

export function MonitorTable<R>({
  rows,
  rowKey,
  rowId,
  guestLabel,
  guest,
  columns: all,
  timezone,
  onOpen,
  fresh,
  phoneSub,
  indent = 42,
}: {
  rows: R[];
  rowKey: (row: R) => string;
  /** An anchor id for ?id= deep links. */
  rowId?: (row: R) => string;
  guestLabel: string;
  /** The guest cell. On a phone row it is called with the grey sub-line
   *  (the `sub` columns, or `phoneSub`) to print under the name. */
  guest: (row: R, sub?: string | null) => React.ReactNode;
  /** The phone row's grey sub-line, when the `sub` columns do not say it. */
  phoneSub?: (row: R, timezone: string, lng: string) => string | null;
  /** The phone lines' indent: the face's width plus its gap (32 + 10 px). */
  indent?: number;
  columns: Column<R>[];
  timezone: string;
  /** A click (or Enter) on a row opens it; its links then live in the modal. */
  onOpen?: (row: R) => void;
  /** A row that just arrived over Realtime (MESITA-5806), marked for a moment. */
  fresh?: (row: R) => boolean;
}) {
  const { language } = useLanguage();
  // A CSV-only column (Visits' Cashback and Ticket) never draws (MESITA-6549).
  const columns = all.filter((c) => !c.csvOnly);
  return (
    <>
      <PhoneRows
        rows={rows}
        rowKey={rowKey}
        rowId={rowId}
        guest={guest}
        columns={columns}
        timezone={timezone}
        language={language}
        onOpen={onOpen}
        fresh={fresh}
        phoneSub={phoneSub}
        indent={indent}
      />
    <div className="hidden overflow-x-auto [scrollbar-width:thin] lg:block">
      <table className="w-full border-collapse">
        <thead className="bg-thead border-hairline border-t">
          {columns.some((c) => c.group) ? (
            // One header over each run of grouped columns (Visits' Bill).
            <tr>
              <td className={cn(STICKY, "bg-thead")} />
              {groupRuns(columns).map((g, i) =>
                g.group ? (
                  <th
                    key={i}
                    scope="colgroup"
                    colSpan={g.span}
                    className="text-muted-foreground border-hairline border-b px-3 pt-2 pb-1 text-center text-ds-footnote font-medium"
                  >
                    {g.group}
                  </th>
                ) : (
                  <td key={i} colSpan={g.span} />
                ),
              )}
            </tr>
          ) : null}
          <tr>
            <th scope="col" className={cn(CELL, STICKY, "bg-thead text-muted-foreground py-3 text-left text-ds-footnote font-medium")}>
              {guestLabel}
            </th>
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className={cn(CELL, "text-muted-foreground py-3 text-ds-footnote font-medium", c.numeric ? "text-right" : "text-left")}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-hairline border-hairline divide-y border-t">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              id={rowId?.(row)}
              className={cn(onOpen && "hover:bg-muted/40 focus-within:bg-muted/40 cursor-pointer", "group", fresh?.(row) && FRESH_ROW)}
              onClick={onOpen ? () => onOpen(row) : undefined}
            >
              <th scope="row" className={cn(CELL, STICKY, "text-left font-normal", fresh?.(row) && FRESH_ROW, onOpen && "group-hover:bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))] group-focus-within:bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))]")}>
                {onOpen ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(row);
                    }}
                    className={cn("-m-1 rounded-md p-1 text-left", FOCUS_RING_CLASS)}
                  >
                    {guest(row)}
                  </button>
                ) : (
                  guest(row)
                )}
              </th>
              {columns.map((c) => {
                const text = c.text(row, timezone, language);
                // A ticket's status wears the catalog's colour (MESITA-5581).
                const color = c.tone?.(row) ?? null;
                return (
                  <td key={c.label} className={cn(CELL, c.numeric && "text-right tabular-nums", c.id === "id" && "text-muted-foreground font-mono text-ds-caption-1", c.ink && INK[c.ink])}>
                    {color ? (
                      <StatusBox label={text} color={color} />
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

/** Below `lg` (MESITA-6550): one card of rows. A row is one button, so the
 *  whole row opens its modal as a table row does; with no `onOpen` it is a
 *  plain block. The table's own ids stay on the rows for ?id= deep links
 *  only on the wide table, so an id is never on the page twice. */
function PhoneRows<R>({
  rows,
  rowKey,
  rowId,
  guest,
  columns,
  timezone,
  language,
  onOpen,
  fresh,
  phoneSub,
  indent,
}: {
  rows: R[];
  rowKey: (row: R) => string;
  rowId?: (row: R) => string;
  guest: (row: R, sub?: string | null) => React.ReactNode;
  columns: Column<R>[];
  timezone: string;
  language: string;
  onOpen?: (row: R) => void;
  fresh?: (row: R) => boolean;
  phoneSub?: (row: R, timezone: string, lng: string) => string | null;
  indent: number;
}) {
  const status = statusColumn(columns);
  const main = mainColumn(columns);
  const subs = columns.filter((c) => c.phone === "sub");
  const lines = columns.filter((c) => c !== status && c !== main && !c.phone);
  return (
    <ul className="divide-hairline border-hairline divide-y border-t lg:hidden">
      {rows.map((row) => {
        const text = (c: Column<R>) => c.text(row, timezone, language);
        const sub = phoneSub ? phoneSub(row, timezone, language) : subs.map(text).filter((v) => v && v !== "—").join(" · ") || null;
        const color = status?.tone?.(row) ?? null;
        // A line with nothing to say ("—") is left out; the modal has every field.
        const shown = lines.map((c) => ({ c, v: text(c) })).filter(({ v }) => v && v !== "—");
        const body = (
          <>
            <span className="min-w-0">{guest(row, sub)}</span>
            {main || status ? (
              // A long one (a bid's deal) wraps, so it never runs over the name.
              <span className="flex max-w-[55vw] shrink-0 flex-col items-end gap-1">
                {main ? <span className="text-right font-semibold tabular-nums">{text(main)}</span> : null}
                {status ? (
                  color ? (
                    <StatusBox label={text(status)} color={color} />
                  ) : (
                    <span className="text-muted-foreground text-ds-caption-1">{text(status)}</span>
                  )
                ) : null}
              </span>
            ) : null}
            {shown.length > 0 ? (
              // Spans, not a dl: the row is a button, which holds phrasing content only.
              <span className="col-span-2 flex flex-col gap-0.5 text-ds-caption-1" style={{ paddingLeft: indent }}>
                {shown.map(({ c, v }) => (
                  <span key={c.label} className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground">{c.group ? `${c.group} · ${c.label}` : c.label}</span>
                    <span className={cn("min-w-0 text-right break-words", c.numeric && "tabular-nums", c.id === "id" && "font-mono", c.ink && INK[c.ink])}>{v}</span>
                  </span>
                ))}
              </span>
            ) : null}
          </>
        );
        const grid = "grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-4 text-left text-ds-subhead sm:px-6";
        return (
          <li key={rowKey(row)} data-row={rowId?.(row)} className={cn(fresh?.(row) && FRESH_ROW)}>
            {onOpen ? (
              <button type="button" onClick={() => onOpen(row)} className={cn(grid, "min-h-11", OPENS, FOCUS_RING_CLASS)}>
                {body}
              </button>
            ) : (
              <div className={grid}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

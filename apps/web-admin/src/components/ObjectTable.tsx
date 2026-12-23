"use client";

// The one page of Objects (Pato, 2026-12-18, MESITA-7416: "one size fits all
// … just a table with a searchbar"): a search over one plain table. Admins,
// Consumers, Managers, Places, Commerces and Stripes each pass their rows and columns
// and nothing else, so no list can look different from the next. Revisions'
// pages use it too, with a State column and one button at the end of a row
// (MESITA-7449). Every list
// is whole, so the search runs here. On a phone the table scrolls sideways
// under its pinned first column, as every admin table does.

import { useMemo, useState } from "react";
import { Button, EmptyState, Notice, SearchField, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { formatCount } from "@/lib/format";

/** Rows drawn at a time, so a list of thousands opens at once. */
const PAGE = 100;

export type ObjectColumn<R> = {
  label: string;
  numeric?: boolean;
  /** A cell that may take several lines (an address, a note). */
  wrap?: boolean;
  cell: (row: R) => React.ReactNode;
};

export function ObjectTable<R>({
  icon,
  title,
  rows,
  rowKey,
  columns,
  action,
  words,
  placeholder,
  empty,
  loadError,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  rows: readonly R[];
  rowKey: (row: R) => string;
  /** The first one is the row's name and stays pinned. */
  columns: readonly ObjectColumn<R>[];
  /** The one button at the end of a row, when the table has any. */
  action?: (row: R) => React.ReactNode;
  /** What the search reads. */
  words: (row: R) => readonly (string | null | undefined)[];
  placeholder: string;
  empty: string;
  loadError: string | null;
  /** Above the search: a form or an outcome. */
  children?: React.ReactNode;
}) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const needle = q.trim().replace(/^[@#]/, "").trim().toLowerCase();
  const found = useMemo(
    () => (needle ? rows.filter((r) => words(r).filter(Boolean).join(" ").toLowerCase().includes(needle)) : rows),
    [rows, words, needle],
  );
  const [first, ...rest] = columns;

  return (
    <SectionCard
      icon={icon}
      title={title}
      right={
        loadError ? null : (
          <span className="text-ds-muted text-ds-footnote tabular-nums" aria-live="polite">
            {needle ? `${formatCount(found.length)} of ${formatCount(rows.length)}` : formatCount(rows.length)}
          </span>
        )
      }
    >
      {loadError ? (
        <Notice tone="error">{loadError}. Reload the page to try again.</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          {children}
          <SearchField
            label="Search"
            value={q}
            onChange={(v) => {
              setQ(v);
              setLimit(PAGE);
            }}
            placeholder={placeholder}
          />
          {found.length === 0 ? (
            <EmptyState>{needle ? "Nothing matches that search." : empty}</EmptyState>
          ) : (
            <Table>
              <THead>
                <Tr>
                  <Th sticky>{first.label}</Th>
                  {rest.map((c) => (
                    <Th key={c.label} numeric={c.numeric}>
                      {c.label}
                    </Th>
                  ))}
                  {action ? (
                    <Th numeric>
                      <span className="sr-only">Action</span>
                    </Th>
                  ) : null}
                </Tr>
              </THead>
              <TBody>
                {found.slice(0, limit).map((row) => (
                  <Tr key={rowKey(row)}>
                    <Td sticky className="min-w-36 font-semibold [overflow-wrap:anywhere]">
                      {first.cell(row)}
                    </Td>
                    {rest.map((c) => (
                      <Td key={c.label} numeric={c.numeric} className={c.wrap ? "min-w-48" : "whitespace-nowrap"}>
                        {c.cell(row) ?? "—"}
                      </Td>
                    ))}
                    {action ? <Td numeric>{action(row)}</Td> : null}
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
          {found.length > limit ? (
            <div>
              <Button tone="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                Show more
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </SectionCard>
  );
}

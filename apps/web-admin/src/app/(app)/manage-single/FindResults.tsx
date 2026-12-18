"use client";

// Single Place › Find › the one results table. A row per place: the place,
// the one state it is in (Not on Mesita when only Google has it), what it
// has, Views · Likes, then, on a word, Google Text Search's rank. The same
// State and Has Multiple Places prints (MESITA-7372); the six yes/no Profile
// States and the six Place States columns left. 50 rows a page.
// Reviews stay off this table. The action sits at the row end.
// Drawn once both have settled, so no row ever moves under the cursor.
//
// Place stays pinned while the other columns scroll. The rank folds into
// one line beneath the address on a phone.

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  EmptyState,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import {
  FIND_PAGE_ROWS,
  WORD_RANK_COLUMNS,
  type FindResult,
  type FindRow,
} from "./find-results";
import { ActionCell, type RowNote } from "./FindActionCell";
import { Pager } from "./FindPager";
import { ProfileCells, QUICK_STATS } from "./FindProfileCells";
import { NameCell, PhoneSources, SourceCell } from "./FindRowCells";
import {
  FIND_TABLE_FRAME,
  GROUP_EDGE,
  PIN_PLACE_CELL,
  PIN_PLACE_HEAD,
} from "./find-table-classes";

const rowNameId = (i: number) => `find-row-name-${i}`;

const NO_IDS: ReadonlySet<string> = new Set();
const NO_ERRORS: Readonly<Record<string, string>> = {};

/** Idle, the click is awaiting the server, or a run is already generating. */
function enrichPhase(
  row: FindRow,
  startingIds: ReadonlySet<string>,
  enrichingIds: ReadonlySet<string>,
): "idle" | "starting" | "enriching" {
  const id = row.mesitaId;
  if (!id) return "idle";
  if (startingIds.has(id)) return "starting";
  if (enrichingIds.has(id) || row.placeHit?.enriching === true) return "enriching";
  return "idle";
}

export function FindResults({
  query,
  result,
  added,
  notes,
  disabled,
  onOpen,
  onOpenGoogle,
  onAdd,
  onEnrich,
  startingIds = NO_IDS,
  enrichingIds = NO_IDS,
  enrichErrors = NO_ERRORS,
  variant = "search",
}: {
  query: string;
  result: FindResult;
  /** This page's Adds: Google Place ID → Mesita id. */
  added: ReadonlyMap<string, string>;
  notes: Readonly<Record<string, RowNote>>;
  disabled: boolean;
  onOpen: (row: FindRow) => void;
  /** Set when Creation › Create-on-open (admin app) is on: a Google-only
   *  row's name creates the place and opens it (MESITA-2298). Unset, the
   *  name links to Google Maps and only the Create button mints. */
  onOpenGoogle?: (row: FindRow) => void;
  onAdd: (row: FindRow) => void;
  onEnrich?: (row: FindRow) => void;
  /** Mesita ids whose Enrich click has not been accepted yet. */
  startingIds?: ReadonlySet<string>;
  /** Mesita ids this page has started, on top of `placeHit.enriching`. */
  enrichingIds?: ReadonlySet<string>;
  /** Mesita id → the last Enrich error. Cleared while a new click is in flight. */
  enrichErrors?: Readonly<Record<string, string>>;
  /** `catalogue` is the empty search: Mesita places only, no rank columns. */
  variant?: "search" | "catalogue";
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const rows = result.rows.map((row) => withAdd(row, added));
  const pages = Math.max(1, Math.ceil(rows.length / FIND_PAGE_ROWS));
  // A new result can be shorter than the page we were on.
  const page = Math.min(pageIndex, pages - 1);
  const first = page * FIND_PAGE_ROWS;
  const shown = rows.slice(first, first + FIND_PAGE_ROWS);
  const failed = new Set(result.failed);
  const ranks = variant === "search";
  // Place, State, Has, the action.
  const colSpan = 4 + QUICK_STATS.length + (ranks ? WORD_RANK_COLUMNS.length : 0);

  if (rows.length === 0) {
    const allFailed = ranks && WORD_RANK_COLUMNS.every((s) => failed.has(s.key));
    // "No place found": the kit's EmptyState, the lead line in ink and the
    // way out under it. When every source failed, the notes say why instead.
    return (
      <div className="mt-5">
        {allFailed ? null : ranks ? (
          <EmptyState className="py-4">
            <span className="text-foreground block break-words">
              Google found nothing for “{query}”.
            </span>
            <span className="mt-1 block">
              Clear Find to see every place on Mesita, or paste its Google Place ID (ChIJ…) to look it up directly.
            </span>
          </EmptyState>
        ) : (
          <EmptyState className="py-4">
            Mesita has no places yet. Paste a Google Place ID (ChIJ…) to create the first.
          </EmptyState>
        )}
        <NoteLines notes={result.notes} />
      </div>
    );
  }

  return (
    <>
      <div className={FIND_TABLE_FRAME}>
        <Table>
          <caption className="sr-only">
            {ranks
              ? `Places matching “${query}”, with their states, and where Google Text Search ranked them`
              : "Every place on Mesita, with its states"}
          </caption>
          <THead>
            <Tr>
              <Th scope="col" className={PIN_PLACE_HEAD}>
                Place
              </Th>
              <Th scope="col">State</Th>
              <Th scope="col">Has</Th>
              {QUICK_STATS.map((q, i) => (
                <Th key={q.key} scope="col" numeric className={i === 0 ? GROUP_EDGE : undefined}>
                  {q.label}
                </Th>
              ))}
              {ranks
                ? WORD_RANK_COLUMNS.map((s, i) => (
                    <Th
                      key={s.key}
                      scope="col"
                      className={"hidden sm:table-cell " + (i === 0 ? GROUP_EDGE : "")}
                    >
                      {s.label}
                      {failed.has(s.key) ? (
                        <span title={`${s.long} failed`} className="text-destructive ml-1 inline-flex align-[-2px]">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span className="sr-only">{s.long} failed</span>
                        </span>
                      ) : null}
                    </Th>
                  ))
                : null}
              <Th scope="col">
                <span className="sr-only">Action</span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {shown.map((row, i) => (
              <Tr key={row.key}>
                <Th scope="row" className={`max-w-[60vw] sm:max-w-[280px] ${PIN_PLACE_CELL}`}>
                  <NameCell
                    row={row}
                    id={rowNameId(first + i)}
                    disabled={disabled}
                    onOpen={onOpen}
                    onOpenGoogle={onOpenGoogle}
                  />
                  {row.address ? (
                    <span className="text-muted-foreground block truncate type-label font-normal">
                      {row.address}
                    </span>
                  ) : null}
                  {ranks ? <PhoneSources row={row} /> : null}
                </Th>
                <ProfileCells
                  row={row}
                  enrichingNow={enrichPhase(row, startingIds, enrichingIds) !== "idle"}
                />
                {ranks
                  ? WORD_RANK_COLUMNS.map((s, i) => (
                      <Td
                        key={s.key}
                        className={"hidden whitespace-nowrap sm:table-cell " + (i === 0 ? GROUP_EDGE : "")}
                      >
                        <SourceCell
                          rank={row.ranks[s.key]}
                          source={s.long}
                          failed={failed.has(s.key)}
                        />
                      </Td>
                    ))
                  : null}
                <Td className="text-right">
                  <ActionCell
                    row={row}
                    note={row.googleId ? notes[row.googleId] : undefined}
                    phase={enrichPhase(row, startingIds, enrichingIds)}
                    enrichError={row.mesitaId ? enrichErrors[row.mesitaId] : undefined}
                    disabled={disabled}
                    onOpen={onOpen}
                    onAdd={onAdd}
                    onEnrich={onEnrich}
                  />
                </Td>
              </Tr>
            ))}
            {pages > 1 ? (
              <Tr>
                <Td colSpan={colSpan}>
                  <Pager
                    page={page}
                    pages={pages}
                    first={first}
                    count={shown.length}
                    total={rows.length}
                    onPage={(next) => {
                      setPageIndex(next);
                      // The new page's first row takes focus once it exists.
                      requestAnimationFrame(() =>
                        document.getElementById(rowNameId(next * FIND_PAGE_ROWS))?.focus(),
                      );
                    }}
                  />
                </Td>
              </Tr>
            ) : null}
          </TBody>
        </Table>
      </div>
      <NoteLines notes={result.notes} />
    </>
  );
}

/** A row this page just created is Mesita's now, whatever the sources said. */
function withAdd(row: FindRow, added: ReadonlyMap<string, string>): FindRow {
  const id = row.googleId ? added.get(row.googleId) : undefined;
  return id ? { ...row, held: true, mesitaId: id } : row;
}

function NoteLines({ notes }: { notes: FindResult["notes"] }) {
  if (notes.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1 break-words">
      {notes.map((n) => (
        <li
          key={n.text}
          className={"type-label " + (n.tone === "error" ? "text-destructive" : "text-muted-foreground")}
        >
          {n.text}
        </li>
      ))}
    </ul>
  );
}

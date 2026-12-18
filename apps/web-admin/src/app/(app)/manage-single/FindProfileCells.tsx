"use client";

// Single Place › Find › a row's state cells (MESITA-7372, Pato: "only display
// shit that makes sense, not all fucking states"): the one state the place is
// in and what it has, the same two Multiple Places prints, then Views · Likes.

import { Chip, Td } from "@/components/admin-ui";
import { hasLine, placeWord, STATE_TONE } from "@/app/(app)/manage-multiple/list-rows";
import type { FindRow } from "./find-results";
import { GROUP_EDGE } from "./find-table-classes";

export function ProfileCells({ row, enrichingNow }: { row: FindRow; enrichingNow: boolean }) {
  const hit = row.placeHit;
  const read = placeWord({ onMesita: row.held, hit });
  // A Rebuild this page just started shows before the next read says so.
  const word = enrichingNow && read === "Live" ? "Rebuilding" : read;
  return (
    <>
      <Td className="whitespace-nowrap">
        <Chip tone={STATE_TONE[word]}>{word}</Chip>
      </Td>
      <Td className="text-muted-foreground max-w-xs min-w-48">{hit ? hasLine(hit) : <Miss label="Has" unread={row.held} />}</Td>
      {QUICK_STATS.map((q, i) => (
        <Td key={q.key} numeric className={`whitespace-nowrap ${i === 0 ? GROUP_EDGE : ""}`}>
          {hit && hit[q.key] != null ? (
            <span className="type-label font-semibold">
              <span className="sr-only">{q.label}: </span>
              {hit[q.key]}
            </span>
          ) : (
            <Miss label={q.label} unread={row.held} />
          )}
        </Td>
      ))}
    </>
  );
}

/** Views · Likes (MESITA-2809): unique members who viewed / liked (saved)
 *  the place. Wire key `saved` is Likes. */
export const QUICK_STATS = [
  { key: "viewed", label: "Views" },
  { key: "saved", label: "Likes" },
] as const;

/** Nothing to show: the place is not on Mesita, or it is and its read failed
 *  ("?", never a false no). */
function Miss({ label, unread }: { label: string; unread: boolean }) {
  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        {unread ? "?" : "—"}
      </span>
      <span className="sr-only">{unread ? `${label}: could not be read` : `${label}: not on Mesita`}</span>
    </>
  );
}

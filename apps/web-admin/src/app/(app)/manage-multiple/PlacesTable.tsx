"use client";

// The places in Actions: the place, its one state, and what it has (or
// Google's rating). After a run the last column says what happened instead.
// No checkboxes since MESITA-7378: the IDs box above decides what is here.

import { businessPlaceHref } from "@/lib/business-url";
import { PlaceDoor } from "@/components/PlaceDoor";
import { Chip, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { BatchRow } from "./batch-throw";
import { hasLine, placeWord, STATE_TONE, type ListRow } from "./list-rows";
import { StateIcon } from "./StateIcon";

function LastCell({ row, result }: { row: ListRow; result: BatchRow | undefined }) {
  if (result) {
    return (
      <span className="flex items-start gap-2">
        <span className="mt-0.5">
          <StateIcon state={result.state} />
        </span>
        <span className={`min-w-0 break-words ${result.error ? "text-destructive" : ""}`}>
          {result.error ?? result.detail ?? "Running"}
        </span>
      </span>
    );
  }
  return <>{row.rating ?? (row.hit ? hasLine(row.hit) : "—")}</>;
}

export function PlacesTable({
  rows,
  lastHead,
  results,
}: {
  rows: readonly ListRow[];
  lastHead: string;
  results: Readonly<Record<string, BatchRow>>;
}) {
  return (
    <Table className="table-fixed">
      <THead>
        <Tr>
          <Th className="pl-6">Place</Th>
          <Th className="w-32">State</Th>
          <Th className="hidden w-2/5 pr-6 md:table-cell">{lastHead}</Th>
        </Tr>
      </THead>
      <TBody>
        {rows.map((row) => {
          const word = placeWord(row);
          const result = results[row.key];
          return (
            <Tr key={row.key}>
              <Td className="pl-6">
                {row.hit ? (
                  <PlaceDoor
                    href={businessPlaceHref(row.hit.id, "admin")}
                    className="block truncate font-medium underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </PlaceDoor>
                ) : (
                  <span className={row.name === row.googleId ? "block font-mono text-xs break-all" : "block truncate font-medium"}>
                    {row.name}
                  </span>
                )}
                {row.address ? <span className="text-muted-foreground block truncate text-xs">{row.address}</span> : null}
                {/* Below md the last column folds in here. */}
                <span className="text-muted-foreground mt-1 block text-xs md:hidden">
                  <LastCell row={row} result={result} />
                </span>
              </Td>
              <Td>
                <Chip tone={STATE_TONE[word]}>{word}</Chip>
              </Td>
              <Td className="text-muted-foreground hidden pr-6 md:table-cell">
                <LastCell row={row} result={result} />
              </Td>
            </Tr>
          );
        })}
      </TBody>
    </Table>
  );
}

"use client";

// The places in Actions: the place and its one state. A last column shows only
// when a row has something for it: Google's rating, or what a run did.
// What a place has (Owned, Reservations…) left with MESITA-7411.
// No checkboxes since MESITA-7378: the IDs box above decides what is here.

import { businessPlaceHref } from "@/lib/business-url";
import { PlaceDoor } from "@/components/PlaceDoor";
import { Chip, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { BatchRow } from "./batch-throw";
import { placeWord, STATE_TONE, type ListRow } from "./list-rows";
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
  return <>{row.rating}</>;
}

export function PlacesTable({
  rows,
  results,
}: {
  rows: readonly ListRow[];
  results: Readonly<Record<string, BatchRow>>;
}) {
  const ran = rows.some((r) => results[r.key]);
  const last = ran || rows.some((r) => r.rating !== null);
  return (
    <Table className="table-fixed">
      <THead>
        <Tr>
          <Th className="pl-6">Place</Th>
          <Th className="w-32">State</Th>
          {last ? <Th className="hidden w-2/5 pr-6 md:table-cell">{ran ? "Result" : "Google rating"}</Th> : null}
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
                {result || row.rating !== null ? (
                  <span className="text-muted-foreground mt-1 block text-xs md:hidden">
                    <LastCell row={row} result={result} />
                  </span>
                ) : null}
              </Td>
              <Td>
                <Chip tone={STATE_TONE[word]}>{word}</Chip>
              </Td>
              {last ? (
                <Td className="text-muted-foreground hidden pr-6 md:table-cell">
                  <LastCell row={row} result={result} />
                </Td>
              ) : null}
            </Tr>
          );
        })}
      </TBody>
    </Table>
  );
}

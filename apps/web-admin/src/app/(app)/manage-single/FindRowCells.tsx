"use client";

// Single Place › Find › a row's own cells: On (Mesita or Google only), the
// name, Google's rank, and the rank folded for a phone.

import { ExternalLink } from "lucide-react";
import { Button, Chip, FOCUS_RING_CLASS } from "@/components/admin-ui";
import { businessPlaceHref } from "@/lib/business-url";
import { PlaceDoor } from "@/components/PlaceDoor";
import { WORD_RANK_COLUMNS, type FindRow } from "./find-results";
import { googleMapsPlaceHref } from "./single-place-lookup";

/** First column. Green when Mesita holds the place; muted when it is
 *  Google only. Google is not a failure, so it is not rose. */
export function HeldCell({ row }: { row: FindRow }) {
  return row.held ? <Chip tone="success">Mesita</Chip> : <Chip>Google only</Chip>;
}

/** A name that is a button, not a link (no id yet, or Create on open):
 *  the kit's quiet button, pulled back to the column's edge. */
const NAME_BUTTON = "-ml-3 max-w-full";

export function NameCell({
  row,
  id,
  disabled,
  onOpen,
  onOpenGoogle,
}: {
  row: FindRow;
  id: string;
  disabled: boolean;
  onOpen: (row: FindRow) => void;
  onOpenGoogle?: (row: FindRow) => void;
}) {
  const name =
    "block truncate font-medium underline underline-offset-4 text-(--brand-pink-text) decoration-(--brand-pink-text) visited:text-(--brand-pink-900) visited:decoration-(--brand-pink-900) " +
    FOCUS_RING_CLASS;
  if (row.held && row.mesitaId) {
    return (
      <PlaceDoor id={id} href={businessPlaceHref(row.mesitaId, "admin")} className={name}>
        {row.name}
      </PlaceDoor>
    );
  }
  if (row.held) {
    // Held per Text Search's join, id unknown: opening takes the identity lookup.
    return (
      <Button
        id={id}
        tone="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => onOpen(row)}
        className={NAME_BUTTON}
      >
        <span className="min-w-0 truncate">{row.name}</span>
      </Button>
    );
  }
  if (row.googleId && onOpenGoogle) {
    // Create on open (MESITA-2298): the name mints the place and opens it.
    return (
      <Button
        id={id}
        tone="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => onOpenGoogle(row)}
        aria-label={`Open ${row.name} on Mesita`}
        className={NAME_BUTTON}
      >
        <span className="min-w-0 truncate">{row.name}</span>
      </Button>
    );
  }
  if (row.googleId) {
    return (
      <a
        id={id}
        href={googleMapsPlaceHref(row.googleId)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${row.name}, opens Google Maps in a new tab`}
        className={`${name} inline-flex max-w-full items-center gap-1`}
      >
        <span className="truncate">{row.name}</span>
        <ExternalLink className="text-muted-foreground h-3 w-3 shrink-0" aria-hidden="true" />
      </a>
    );
  }
  return (
    <span id={id} tabIndex={-1} className="text-foreground block truncate font-medium">
      {row.name}
    </span>
  );
}

export function SourceCell({
  rank,
  source,
  failed,
}: {
  rank: number | null;
  source: string;
  failed: boolean;
}) {
  if (rank != null) {
    return (
      <>
        <span aria-hidden="true" className="text-foreground type-label font-semibold tabular-nums">
          #{rank}
        </span>
        <span className="sr-only">
          {source}: rank {rank}
        </span>
      </>
    );
  }
  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        —
      </span>
      <span className="sr-only">{failed ? `${source} failed` : `Not found by ${source}`}</span>
    </>
  );
}

/** Google's rank, folded into one line for a phone. A miss is omitted. */
export function PhoneSources({ row }: { row: FindRow }) {
  const parts = WORD_RANK_COLUMNS.flatMap((s) =>
    row.ranks[s.key] != null ? [`${s.short} #${row.ranks[s.key]}`] : [],
  );
  if (parts.length === 0) return null;
  return (
    <span className="text-muted-foreground mt-1 block type-label font-normal tabular-nums sm:hidden">
      {parts.join(" · ")}
    </span>
  );
}

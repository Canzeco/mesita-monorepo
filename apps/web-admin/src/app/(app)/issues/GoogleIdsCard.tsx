import { INSET_CLASS } from "@/components/admin-ui/classes";
import { Fingerprint } from "lucide-react";
import { Notice, SectionCard } from "@/components/admin-ui";
import { businessPlaceHref } from "@/lib/business-url";
import { formatDateTime } from "@/lib/format";
import type { GoogleIdRow, GoogleIdsResult } from "../logs/actions";

// Places whose Google ID waits for a person (MESITA-7107): Mesita changes an
// ID by itself only when there is no doubt. Each opens on the place's Admin
// tab, whose Google ID card settles it. Empty, the card is not drawn.

function why(row: GoogleIdRow): string {
  if (row.problem === "moved") return "Google says it moved to another listing";
  if (row.problem === "taken") return `Its new Google ID already belongs to ${row.held_by?.name ?? "another place"}`;
  return "Google no longer knows its ID, and no single listing matches it";
}

export function GoogleIdsCard({ result }: { result: GoogleIdsResult }) {
  if (result.ok && result.places.length === 0) return null;
  return (
    <SectionCard
      icon={<Fingerprint />}
      title={result.ok ? `Google IDs to look at (${result.places.length})` : "Google IDs to look at"}
      subtitle={
        !result.ok
          ? "The list could not be read. This is not an empty list."
          : result.more
            ? `Set the right ID on each place's Admin tab. Showing the ${result.cap} newest.`
            : "Set the right ID on each place's Admin tab."
      }
    >
      {!result.ok ? <Notice className="mt-ds-lg">{result.error}</Notice> : (
        <ul className="mt-ds-lg flex flex-col gap-ds-sm">
          {result.places.map((row) => (
            <li key={row.place_id} className={`${INSET_CLASS} flex min-w-0 flex-col gap-ds-sm`}>
              <div className="flex flex-wrap items-center gap-x-ds-sm gap-y-ds-xs">
                <a href={businessPlaceHref(row.place_id, "admin")} target="_blank" rel="noreferrer" className="text-ds-subhead font-semibold underline-offset-2 hover:underline">
                  {row.name}
                </a>
                <time className="text-ds-muted text-ds-caption-2 tabular-nums" dateTime={row.problem_at}>{formatDateTime(row.problem_at)}</time>
              </div>
              <p className="text-ds-danger text-ds-subhead font-semibold">{why(row)}</p>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

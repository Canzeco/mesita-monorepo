import { INSET_CLASS } from "@/components/admin-ui/classes";
import { AlertTriangle } from "lucide-react";
import { reservationTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import { Chip, Notice, SectionCard, StatusChip } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import type { NeedsAttentionRow } from "../reservations-config/catalog";

function whyAttention(row: NeedsAttentionRow): string {
  if (row.notice_state === "failed") {
    // Every notice rings the place (MESITA-5944, MESITA-7295).
    switch (row.notice_kind) {
      case "place_cancel":
        return "Place never told the table was cancelled";
      case "offer_taken":
        return "Place never told which offered time the guest took";
      case "change_declined":
        return "Place never told the guest kept the original table";
      default:
        return "Place notice never delivered";
    }
  }
  return "Booking run died";
}

// Server-rendered from page.tsx: each row's status is the ticket catalog's
// word and colour (docs/tickets/the-catalog.md), never the stored value.
function catalogStatus(row: NeedsAttentionRow, now = Date.now()) {
  return reservationTicketStatus(
    { status: row.state, attempts_state: row.attempts_state, reserved_at: row.reserved_at },
    now,
  );
}

export function NeedsAttentionCard({
  rows,
  error = null,
  more = false,
  cap = null,
}: {
  rows: NeedsAttentionRow[];
  error?: string | null;
  more?: boolean;
  /** How many the server lists at most, as it says (MESITA-6015). */
  cap?: number | null;
}) {
  if (!error && rows.length === 0) return null;
  return (
    <SectionCard
      icon={<AlertTriangle />}
      title={error ? "Reservations that need attention" : `Reservations that need attention (${rows.length})`}
      subtitle={
        error
          ? "The list could not be read. This is not an empty list."
          : more
            ? `These do not fix themselves. Showing the ${cap ?? rows.length} newest. Older failures are not listed.`
            : "These do not fix themselves."
      }
    >
      {error ? <Notice className="mt-ds-lg">{error}</Notice> : null}
      {rows.length > 0 ? (
        <ul className="mt-ds-lg flex flex-col gap-ds-sm">
          {rows.map((row) => (
            <li
              key={row.id}
              className={`${INSET_CLASS} flex min-w-0 flex-col gap-ds-sm`}
            >
              <div className="flex flex-wrap items-center gap-x-ds-sm gap-y-ds-xs">
                <span className="font-mono text-ds-caption-1 font-semibold tabular-nums">
                  #{row.reference_code ?? row.id.slice(0, 8)}
                </span>
                <StatusChip
                  type="reservation"
                  status={catalogStatus(row)}
                />
                {row.is_test ? <Chip>test</Chip> : null}
                <time className="text-ds-muted tabular-nums text-ds-caption-2" dateTime={row.reserved_at}>
                  {formatDateTime(row.reserved_at)}
                </time>
              </div>
              <p className="text-ds-danger text-ds-subhead font-semibold">{whyAttention(row)}</p>
              {row.last_call_state ? (
                <p className="text-ds-muted text-ds-caption-2 wrap-anywhere">{row.last_call_state}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </SectionCard>
  );
}

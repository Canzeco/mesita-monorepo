import { AlertTriangle } from "lucide-react";
import { reservationTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import { Chip, Notice, SectionCard, StatusChip } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import type { NeedsAttentionRow } from "../reservations-config/catalog";

function whyAttention(row: NeedsAttentionRow): string {
  if (row.notice_state === "failed") {
    // Who the failed notice was for (MESITA-5944): only guest_cancel is the
    // guest's; the other three ring the place.
    switch (row.notice_kind) {
      case "place_cancel":
        return "Place never told the table was cancelled";
      case "offer_taken":
        return "Place never told which offered time the guest took";
      case "change_declined":
        return "Place never told the guest kept the original table";
      default:
        return "Guest never told the table was cancelled";
    }
  }
  if (row.attempts_state === "error") return "Booking run died";
  if (row.callback_state === "failed") return "Guest call could not be placed";
  if (row.reminder_state === "failed")
    return "Reminder call could not be placed";
  return "Place confirmed, guest never picked up";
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
      {error ? <Notice className="mt-4">{error}</Notice> : null}
      {rows.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2">
          {rows.map((row) => (
            <li
              key={row.id}
              className="border-border bg-card flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 sm:p-4"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-xs font-semibold tabular-nums">
                  #{row.reference_code ?? row.id.slice(0, 8)}
                </span>
                <StatusChip
                  type="reservation"
                  status={catalogStatus(row)}
                />
                {row.is_test ? <Chip>test</Chip> : null}
                <time className="text-muted-foreground tabular-nums type-meta" dateTime={row.reserved_at}>
                  {formatDateTime(row.reserved_at)}
                </time>
              </div>
              <p className="text-destructive text-sm font-medium">{whyAttention(row)}</p>
              {row.last_call_state ? (
                <p className="text-muted-foreground type-meta wrap-anywhere">{row.last_call_state}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </SectionCard>
  );
}

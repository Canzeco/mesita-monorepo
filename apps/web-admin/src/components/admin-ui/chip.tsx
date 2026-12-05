import { ticketStatus, type TicketType } from "@mesita/place-profile/lib/ticket-catalog";
import { Badge, StatusBadge } from "./ui/badge";

export type ChipTone = "neutral" | "success" | "warning" | "danger";

/**
 * The one chip. success = done, live or on; warning = needs attention,
 * pending or fallback; danger = failed or blocked; neutral = everything else,
 * every category label included (told apart by text, never by hue). `dot`
 * marks a live or running state only.
 */
export function Chip({
  tone = "neutral",
  dot = false,
  className,
  children,
  ...rest
}: {
  tone?: ChipTone;
  dot?: boolean;
  /** Layout only (margin). */
  className?: string;
  children: React.ReactNode;
} & Omit<React.ComponentProps<"span">, "className" | "children">) {
  return (
    <Badge tone={tone} className={className} {...rest}>
      {dot ? <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : null}
      {children}
    </Badge>
  );
}

/**
 * A ticket's status, word and colour both from the ticket status catalog
 * (packages/place-profile/src/lib/ticket-catalog.ts, MESITA-5582): the same
 * ticket reads the same word here, in the Business Monitor and in the
 * consumer app. `status` is a catalog key (the server's `ticket_status`); a
 * key the catalog does not hold, or none, reads Unknown, never the raw
 * string. `dot` marks a status that is running now. `label` is the catalog's
 * own longer wording for this row, never a word of the page's: a voucher
 * refunded in part reads "Refunded MX$200 of MX$1,000" (the catalog's
 * `voucherRefundedLabel`, MESITA-5643).
 */
export function StatusChip({
  type,
  status,
  label,
  dot = false,
  className,
}: {
  type: TicketType;
  status: string | null | undefined;
  label?: string;
  dot?: boolean;
  /** Layout only (margin). */
  className?: string;
}) {
  const row = status ? ticketStatus(type, status) : null;
  // Unknown wears the status box too (grey, title case), so it reads like the
  // catalog words beside it, never as the kit's small capitals (MESITA-5759).
  if (!row) {
    return (
      <StatusBadge color="grey" className={className} data-ticket-status="unknown">
        Unknown
      </StatusBadge>
    );
  }
  return (
    <StatusBadge color={row.color} className={className} data-ticket-status={row.key}>
      {dot ? <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : null}
      {label ?? row.label}
    </StatusBadge>
  );
}

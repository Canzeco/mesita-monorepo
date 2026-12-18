import { INSET_CLASS } from "@/components/admin-ui/classes";
import { AlertTriangle } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { voucherRefundedLabel } from "@mesita/place-profile/lib/ticket-catalog";
import { SectionCard, StatusChip } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import type { VoucherDispute } from "../payments/actions";
import type { VoucherSize } from "../payments/package-rules";

// THE CHARGEBACK ALERT (MESITA-5138): every voucher purchase Stripe has
// ever disputed, newest first by `voucherDisputes`' own sort; a lost one and
// then a Big one break a tie on age. Written by connect-events.ts's charge.dispute.created /
// charge.dispute.closed handler onto wallet_purchases.dispute_status; read
// straight back here, same card shape as NeedsAttentionCard beside it — the
// one alert style this console has left after Pato killed the Alerts rail
// (MESITA-2745). Hidden when there is nothing to show.
//
// The chip is the purchase's one status from the ticket status catalog
// (`ticket_status`, MESITA-5582): Disputed while the bank decides, Refunded
// once the money went back, Completed or Paid, bonus pending after a win. Its
// word and colour are the catalog's. The line under the money says what
// Stripe's dispute did, in a sentence; Stripe's own word is never printed.
//
// The word is true about the money (MESITA-5643). A lost dispute whose credit
// was not taken back (the purchase is still stored paid) stays Disputed, in
// red, and its sentence says so; a refund of a part says the part,
// "Refunded MX$200 of MX$1,000", never the bare word.
//
// MESITA-6016: the title counts only the disputes still open (a response is
// due, or Stripe is reviewing); a status this card does not know reads
// "Unknown status", never "Open".

/** Stripe's dispute statuses that are still open: a response is due, or
 *  Stripe is deciding. Every other status is closed. */
const OPEN_DISPUTE_STATUSES = new Set(["needs_response", "warning_needs_response", "under_review", "warning_under_review"]);

// "Welcome" names only an old sale: none sells in the MVP (MESITA-6212).
const SIZE_NAME: Record<VoucherSize, string> = { welcome: "Welcome", small: "Small", medium: "Medium", big: "Big" };

/** `ticketStatus` is the purchase's catalog status: a lost dispute that still
 *  reads Disputed has not had its credit taken back. */
function statusWord(status: string, ticketStatus: string | null): string {
  switch (status) {
    case "lost":
      return ticketStatus === "disputed" ? "Lost: the credit is not taken back yet" : "Lost: the credit was taken back";
    case "won":
      return "Won: nothing moved";
    case "warning_closed":
      return "Closed with a warning: nothing moved";
    case "charge_refunded":
      return "Refunded before Stripe decided";
    case "under_review":
    case "warning_under_review":
      return "Under review";
    case "needs_response":
    case "warning_needs_response":
      return "Open: needs a response";
    default:
      return `Unknown status: ${status || "none"}`;
  }
}

export function VoucherDisputeAlertCard({ disputes }: { disputes: VoucherDispute[] }) {
  if (disputes.length === 0) return null;
  const open = disputes.filter((d) => OPEN_DISPUTE_STATUSES.has(d.dispute_status)).length;
  return (
    <SectionCard
      icon={<AlertTriangle />}
      title={`Voucher disputes and chargebacks (${open} open)`}
      subtitle="Stripe opened these against a voucher purchase. An open one waits on a response or on Stripe's decision; a lost one takes the credit back and then reads Refunded; the others are closed."
      id="voucher-disputes"
    >
      <ul className="flex flex-col gap-2" data-admin-voucher-disputes>
        {disputes.map((d) => (
          <li key={d.id} className={`${INSET_CLASS} flex flex-col gap-1`} data-voucher-dispute={d.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{SIZE_NAME[d.size] ?? d.size}</span>
              <StatusChip
                type="voucher"
                status={d.ticket_status}
                label={d.ticket_status === "refunded" ? voucherRefundedLabel(d, (cents) => moneyLabel(cents, d.currency)) : undefined}
              />
              <span className="text-muted-foreground text-xs">{d.place_name}</span>
              <span className="text-muted-foreground text-xs">{formatDateTime(d.disputed_at)}</span>
            </div>
            <p className="text-sm tabular-nums">
              {moneyLabel(d.amount_cents, d.currency)} paid + {moneyLabel(d.bonus_cents, d.currency)} bonus
            </p>
            <p className={d.dispute_status === "lost" ? "text-destructive text-xs font-medium" : "text-muted-foreground text-xs"}>
              {statusWord(d.dispute_status, d.ticket_status)}
            </p>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

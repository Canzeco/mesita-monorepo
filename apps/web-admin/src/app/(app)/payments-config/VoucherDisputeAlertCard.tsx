import { AlertTriangle } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { voucherRefundedLabel } from "@mesita/place-profile/lib/ticket-catalog";
import { SectionCard, StatusChip } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import type { VoucherDispute } from "./actions";
import type { VoucherSize } from "./package-rules";

// THE CHARGEBACK ALERT (MESITA-5138): every voucher purchase Stripe has
// ever disputed, Big ($MX10,000 at +50% bonus) first by `voucherDisputes`'
// own sort. Written by connect-events.ts's charge.dispute.created /
// charge.dispute.closed handler onto wallet_purchases.dispute_status; read
// straight back here, same card shape as Logs' NeedsAttentionCard — the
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
    default:
      return "Open: needs a response";
  }
}

export function VoucherDisputeAlertCard({ disputes }: { disputes: VoucherDispute[] }) {
  if (disputes.length === 0) return null;
  return (
    <SectionCard
      icon={<AlertTriangle />}
      title={`Voucher disputes and chargebacks (${disputes.length})`}
      subtitle="Stripe opened these against a voucher purchase. A lost one takes the credit back and then reads Refunded; the rest still wait on Stripe."
      id="voucher-disputes"
    >
      <ul className="mt-4 flex flex-col gap-2" data-admin-voucher-disputes>
        {disputes.map((d) => (
          <li key={d.id} className="border-border bg-card flex flex-col gap-1 rounded-xl border p-3" data-voucher-dispute={d.id}>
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

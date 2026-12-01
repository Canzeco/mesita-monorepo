import { AlertTriangle } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Chip, SectionCard } from "@/components/admin-ui";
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

const SIZE_NAME: Record<VoucherSize, string> = { welcome: "Welcome", small: "Small", medium: "Medium", big: "Big" };

function statusTone(status: string): "danger" | "warning" {
  return status === "lost" ? "danger" : "warning";
}

function statusWord(status: string): string {
  switch (status) {
    case "lost":
      return "Lost: the credit was taken back";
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
      subtitle="Stripe opened these against a voucher purchase. A lost one already took the credit back; the rest still wait on Stripe."
      id="voucher-disputes"
    >
      <ul className="mt-5 space-y-2" data-admin-voucher-disputes>
        {disputes.map((d) => (
          <li key={d.id} className="border-border bg-card flex flex-col gap-1 rounded-xl border p-3" data-voucher-dispute={d.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{SIZE_NAME[d.size] ?? d.size}</span>
              <Chip tone={statusTone(d.dispute_status)}>{d.dispute_status}</Chip>
              <span className="text-muted-foreground text-xs">{d.place_name}</span>
              <span className="text-muted-foreground text-xs">{formatDateTime(d.disputed_at)}</span>
            </div>
            <p className="text-sm tabular-nums">
              {moneyLabel(d.amount_cents, d.currency)} paid + {moneyLabel(d.bonus_cents, d.currency)} bonus
            </p>
            <p className={d.dispute_status === "lost" ? "text-destructive text-xs font-medium" : "text-muted-foreground text-xs"}>
              {statusWord(d.dispute_status)}
            </p>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

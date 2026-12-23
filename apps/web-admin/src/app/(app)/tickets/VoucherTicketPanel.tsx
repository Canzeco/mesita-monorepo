import Link from "next/link";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { StatusChip, buttonClass } from "@/components/admin-ui";
import { INSET_CLASS } from "@/components/admin-ui/classes";
import { formatDateTime } from "@/lib/format";
import type { VoucherTicket } from "../payments/actions";
import { SIZE_NAME } from "../trends/VoucherSalesCard";

// THE VOUCHER TICKET (MESITA-5603): one voucher purchase, opened from
// Tickets › Vouchers with `?tab=vouchers&ticket=<id>` and read on the server.
// The first lines are the owner's Activity breakdown, built by the same server
// code. The last are Mesita's alone: Stripe's processing fee as Stripe reported
// it, Mesita's fee Stripe gave back with a refund (MESITA-5888, shown once any
// came back), and Mesita's net, which the server already worked out without
// that returned fee. An amount the server holds no number for reads
// "Not recorded", never zero. Nothing here adds or subtracts.

const METHOD_NAME: Record<string, string> = { card: "Card", express: "Apple Pay or Google Pay", apple_pay: "Apple Pay", google_pay: "Google Pay" };
const NOT_RECORDED = "Not recorded";

function money(cents: number | null, currency: string): string {
  return cents === null ? NOT_RECORDED : moneyLabel(cents, currency);
}

function Line({ label, value, note, name }: { label: string; value: string; note?: string; name: string }) {
  return (
    <div className="border-ds-separator flex items-baseline justify-between gap-ds-lg border-b py-ds-sm last:border-b-0" data-voucher-ticket-line={name}>
      <dt className="text-ds-muted text-ds-subhead">
        {label}
        {note ? <span className="block text-ds-caption-1">{note}</span> : null}
      </dt>
      <dd className="text-ds-subhead font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Who Stripe took its fee from, in words; nothing when no fee is stored. */
function payerNote(t: VoucherTicket): string | undefined {
  if (t.stripe_fee_payer === "account") return "Stripe took it from the place";
  if (t.stripe_fee_payer === "application") return "Stripe took it from Mesita";
  return undefined;
}

function netNote(t: VoucherTicket): string | undefined {
  if (t.mesita_net_cents === null) return undefined;
  if (!t.mesita_fee_at_charge) return "The charge carried no Mesita fee: this share was not collected";
  const returned = t.mesita_fee_refunded_cents > 0 ? ", less the fee returned" : "";
  return t.stripe_fee_payer === "application" ? `Mesita share${returned}, less Stripe's fee` : `Mesita share${returned}; the place paid Stripe`;
}

export function VoucherTicketPanel({ ticket }: { ticket: VoucherTicket }) {
  const c = ticket.currency;
  return (
    <div className={INSET_CLASS} id="voucher-ticket" data-admin-voucher-ticket={ticket.id}>
      <div className="flex flex-wrap items-center gap-ds-sm">
        <span className="font-semibold">{ticket.size ? SIZE_NAME[ticket.size] : "Voucher"}</span>
        <StatusChip type="voucher" status={ticket.ticket_status} />
        <span className="text-ds-muted text-ds-caption-1">{ticket.place_name}</span>
        {ticket.paid_at ? <span className="text-ds-muted text-ds-caption-1">{formatDateTime(ticket.paid_at)}</span> : null}
        <Link href="/tickets?tab=vouchers" scroll={false} className={buttonClass({ tone: "ghost", size: "sm", className: "ml-auto" })}>
          Close
        </Link>
      </div>
      <p className="text-ds-muted text-ds-caption-2 mt-ds-lg font-semibold">What the owner sees</p>
      <dl data-voucher-ticket-owner>
        <Line name="paid" label="Amount paid" value={moneyLabel(ticket.paid_cents, c)} />
        <Line name="place_share" label="Place share" value={money(ticket.place_share_cents, c)} />
        <Line name="mesita_share" label="Mesita share" value={money(ticket.mesita_share_cents, c)} />
        <Line name="credits_now" label="Credits now" value={moneyLabel(ticket.credits_now_cents, c)} />
        <Line
          name="bonus"
          label="Bonus"
          value={ticket.bonus_cents > 0 ? moneyLabel(ticket.bonus_cents, c) : "None"}
          note={ticket.bonus_available_at ? `Released ${formatDateTime(ticket.bonus_available_at)}` : undefined}
        />
        <Line name="credit_line" label="Prepaid capacity used" value={moneyLabel(ticket.credit_line_cents, c)} />
        <Line name="payment_method" label="Payment method" value={METHOD_NAME[ticket.payment_method] ?? ticket.payment_method} />
        {ticket.refunded_cents > 0 ? <Line name="refunded" label="Refunded" value={moneyLabel(ticket.refunded_cents, c)} /> : null}
      </dl>
      <p className="text-ds-muted text-ds-caption-2 mt-ds-lg font-semibold">Mesita only</p>
      <dl data-voucher-ticket-admin>
        <Line name="stripe_fee" label="Stripe's processing fee" value={money(ticket.stripe_fee_cents, ticket.stripe_fee_currency ?? c)} note={payerNote(ticket)} />
        {ticket.mesita_fee_refunded_cents > 0 ? (
          <Line
            name="mesita_fee_returned"
            label="Mesita fee returned"
            value={moneyLabel(ticket.mesita_fee_refunded_cents, c)}
            note="Stripe gave it back with the refund"
          />
        ) : null}
        <Line name="mesita_net" label="Mesita's net" value={money(ticket.mesita_net_cents, c)} note={netNote(ticket)} />
      </dl>
    </div>
  );
}

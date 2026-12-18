import { INSET_CLASS } from "@/components/admin-ui/classes";
import Link from "next/link";
import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { EmptyState, Notice, SectionCard, StatusChip, TBody, THead, Table, Td, Th, Tr, buttonClass } from "@/components/admin-ui";
import { formatDateTime, formatShortDate } from "@/lib/format";
import type { ActionResult } from "@/lib/action-result";
import type { SizeTotal, VoucherPurchaseRow, VoucherSalesWeek, VoucherTicket } from "../payments/actions";
import { VOUCHER_SIZES, type VoucherSize } from "../payments/package-rules";

// VOUCHER SALES BY WEEK (MESITA-5138): the count and money of Small, Medium
// and Big voucher sales (no Welcome in the MVP, MESITA-6212: a Welcome column
// shows only for a week that holds an old Welcome sale), per place and in total, by week —
// how the team learns whether the fixed package (Admin › Offers'
// Admin › Pricing) is the right one. Server-grouped by
// admin-voucher-sales-get; nothing here computes a total.
//
// THE VOUCHER TICKET (MESITA-5603, Genesis M table "Voucher ticket —
// Monitor"): under the weeks, the newest purchases; one opens as a ticket
// (`?ticket=<id>`, read on the server). The ticket's first eight lines are
// the owner's Activity breakdown, built by the same server code. The last
// lines are Mesita's alone: Stripe's processing fee as Stripe reported it,
// Mesita's fee Stripe gave back with a refund (MESITA-5888, shown once any
// came back), and Mesita's net, which the server already worked out without
// that returned fee. An amount the server holds no number for reads
// "Not recorded", never zero. Nothing here adds or subtracts.

const SIZE_NAME: Record<VoucherSize, string> = { welcome: "Welcome", small: "Small", medium: "Medium", big: "Big" };
const METHOD_NAME: Record<string, string> = { card: "Card", express: "Apple Pay or Google Pay", apple_pay: "Apple Pay", google_pay: "Google Pay" };
const NOT_RECORDED = "Not recorded";

function cell(t: SizeTotal, currency: string): string {
  if (t.count === 0) return "—";
  return `${t.count} · ${moneyLabel(t.amount_cents + t.bonus_cents, currency)}`;
}

function WeekTable({ week }: { week: VoucherSalesWeek }) {
  const sizes: readonly VoucherSize[] = week.total.welcome.count > 0 ? ["welcome", ...VOUCHER_SIZES] : VOUCHER_SIZES;
  return (
    <div className="mt-6" data-admin-voucher-week={week.week_start}>
      <p className="text-sm font-semibold">
        Week of {formatShortDate(`${week.week_start}T12:00:00Z`)} <span className="text-muted-foreground font-normal">· {week.currency}</span>
      </p>
      <div className="mt-2">
        <Table className="min-w-[640px]">
          <THead>
            <Tr>
              <Th sticky>Place</Th>
              {sizes.map((s) => (
                <Th key={s} numeric>
                  {SIZE_NAME[s]}
                </Th>
              ))}
            </Tr>
          </THead>
          <TBody>
            <Tr data-voucher-week-total>
              <Td sticky className="font-semibold">
                Total
              </Td>
              {sizes.map((s) => (
                <Td key={s} numeric className="font-semibold whitespace-nowrap">
                  {cell(week.total[s], week.currency)}
                </Td>
              ))}
            </Tr>
            {week.places.map((p) => (
              <Tr key={p.place_id} data-voucher-week-place={p.place_id}>
                <Td sticky>{p.place_name}</Td>
                {sizes.map((s) => (
                  <Td key={s} numeric className="whitespace-nowrap">
                    {cell(p[s], p.currency)}
                  </Td>
                ))}
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
    </div>
  );
}

function money(cents: number | null, currency: string): string {
  return cents === null ? NOT_RECORDED : moneyLabel(cents, currency);
}

function Line({ label, value, note, name }: { label: string; value: string; note?: string; name: string }) {
  return (
    <div className="border-border flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0" data-voucher-ticket-line={name}>
      <dt className="text-muted-foreground text-sm">
        {label}
        {note ? <span className="block text-xs">{note}</span> : null}
      </dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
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

function TicketPanel({ ticket }: { ticket: VoucherTicket }) {
  const c = ticket.currency;
  return (
    <div className={`${INSET_CLASS} mt-6`} id="voucher-ticket" data-admin-voucher-ticket={ticket.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{ticket.size ? SIZE_NAME[ticket.size] : "Voucher"}</span>
        <StatusChip type="voucher" status={ticket.ticket_status} />
        <span className="text-muted-foreground text-xs">{ticket.place_name}</span>
        {ticket.paid_at ? <span className="text-muted-foreground text-xs">{formatDateTime(ticket.paid_at)}</span> : null}
        <Link href="/logs?tab=sales#voucher-sales" scroll={false} className={buttonClass({ tone: "ghost", size: "sm", className: "ml-auto" })}>
          Close
        </Link>
      </div>
      <p className="text-muted-foreground type-label mt-4 font-semibold">What the owner sees</p>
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
        <Line name="credit_line" label="Credit line drawn" value={moneyLabel(ticket.credit_line_cents, c)} />
        <Line name="payment_method" label="Payment method" value={METHOD_NAME[ticket.payment_method] ?? ticket.payment_method} />
        {ticket.refunded_cents > 0 ? <Line name="refunded" label="Refunded" value={moneyLabel(ticket.refunded_cents, c)} /> : null}
      </dl>
      <p className="text-muted-foreground type-label mt-4 font-semibold">Mesita only</p>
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

function PurchaseList({ purchases, openId }: { purchases: VoucherPurchaseRow[]; openId: string | null }) {
  return (
    <div className="mt-8" data-admin-voucher-purchases>
      <p className="text-sm font-semibold">Latest purchases</p>
      <p className="text-muted-foreground text-xs">Open one to see its ticket.</p>
      <div className="mt-2">
        <Table className="min-w-[560px]">
          <THead>
            <Tr>
              <Th sticky>Place</Th>
              <Th>Voucher</Th>
              <Th numeric>Paid</Th>
              <Th numeric>Bonus</Th>
              <Th>When</Th>
              <Th>Ticket</Th>
            </Tr>
          </THead>
          <TBody>
            {purchases.map((p) => (
              <Tr key={p.id} data-voucher-purchase={p.id}>
                <Td sticky className="min-w-36">{p.place_name}</Td>
                <Td>{SIZE_NAME[p.size]}</Td>
                <Td numeric>{moneyLabel(p.amount_cents, p.currency)}</Td>
                <Td numeric>{moneyLabel(p.bonus_cents, p.currency)}</Td>
                <Td className="whitespace-nowrap">{formatDateTime(p.paid_at)}</Td>
                <Td>
                  {p.id === openId ? (
                    <span className="text-muted-foreground text-sm whitespace-nowrap">Open below</span>
                  ) : (
                    <Link href={`/logs?tab=sales&ticket=${p.id}#voucher-ticket`} className={buttonClass({ tone: "secondary", size: "sm" })}>
                      Open
                    </Link>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
    </div>
  );
}

export function VoucherSalesCard({
  capped = false,
  weeks,
  windowWeeks,
  purchases,
  ticket,
}: {
  /** The read hit its ceiling: the counts are a floor. */
  capped?: boolean;
  weeks: VoucherSalesWeek[];
  windowWeeks: number;
  purchases: VoucherPurchaseRow[];
  /** The opened purchase's ticket read, or null when none is open. */
  ticket: ActionResult<{ ticket: VoucherTicket }> | null;
}) {
  return (
    <SectionCard
      icon={<ChartBarIcon aria-hidden />}
      title="Voucher sales by week"
      subtitle={`Small, Medium and Big, per place and in total, the last ${windowWeeks} weeks. Count · price + bonus.`}
      id="voucher-sales"
    >
      {capped ? <Notice tone="warning">The read hit its ceiling: these counts are a floor, not exact.</Notice> : null}
      {weeks.length === 0 ? (
        <div data-admin-voucher-sales-empty>
          <EmptyState>No voucher sales in the last {windowWeeks} weeks.</EmptyState>
        </div>
      ) : (
        weeks.map((w) => <WeekTable key={`${w.week_start}-${w.currency}`} week={w} />)
      )}
      {purchases.length > 0 ? <PurchaseList purchases={purchases} openId={ticket?.ok ? ticket.ticket.id : null} /> : null}
      {ticket === null ? null : ticket.ok ? (
        <TicketPanel ticket={ticket.ticket} />
      ) : (
        <div className="mt-6" id="voucher-ticket">
          <Notice>Couldn&apos;t open the voucher ticket: {ticket.error}</Notice>
        </div>
      )}
    </SectionCard>
  );
}

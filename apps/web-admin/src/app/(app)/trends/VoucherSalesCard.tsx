import Link from "next/link";
import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { EmptyState, Notice, SectionCard, TBody, THead, Table, Td, Th, Tr, buttonClass } from "@/components/admin-ui";
import { formatDateTime, formatShortDate } from "@/lib/format";
import type { SizeTotal, VoucherPurchaseRow, VoucherSalesWeek } from "../payments/actions";
import { VOUCHER_SIZES, type VoucherSize } from "../payments/package-rules";

// VOUCHER SALES BY WEEK (MESITA-5138): the count and money of Small, Medium
// and Big voucher sales (no Welcome in the MVP, MESITA-6212: a Welcome column
// shows only for a week that holds an old Welcome sale), per place and in total, by week —
// how the team learns whether the fixed package (Admin › Offers'
// Admin › Pricing) is the right one. Server-grouped by
// admin-voucher-sales-get; nothing here computes a total.
// Under the weeks, the newest purchases; one opens as a ticket on Tickets ›
// Vouchers (VoucherTicketPanel.tsx).

export const SIZE_NAME: Record<VoucherSize, string> = { welcome: "Welcome", small: "Small", medium: "Medium", big: "Big" };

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

function PurchaseList({ purchases }: { purchases: VoucherPurchaseRow[] }) {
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
                  <Link href={`/tickets?tab=vouchers&ticket=${p.id}#voucher-ticket`} className={buttonClass({ tone: "secondary", size: "sm" })}>
                    Open
                  </Link>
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
}: {
  /** The read hit its ceiling: the counts are a floor. */
  capped?: boolean;
  weeks: VoucherSalesWeek[];
  windowWeeks: number;
  purchases: VoucherPurchaseRow[];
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
      {purchases.length > 0 ? <PurchaseList purchases={purchases} /> : null}
    </SectionCard>
  );
}

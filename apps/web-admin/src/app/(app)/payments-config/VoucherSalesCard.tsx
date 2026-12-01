import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import type { SizeTotal, VoucherSalesWeek } from "./actions";
import { VOUCHER_SIZES, type VoucherSize } from "./package-rules";

// VOUCHER SALES BY WEEK (MESITA-5138): the count and money of Welcome,
// Small, Medium and Big voucher sales, per place and in total, by week —
// how the team learns whether the fixed package (Admin › Offers'
// CashbackDefaultsCard, above) is the right one. Server-grouped by
// admin-web-get-voucher-sales; nothing here computes a total.

const SIZE_NAME: Record<VoucherSize, string> = { welcome: "Welcome", small: "Small", medium: "Medium", big: "Big" };

function cell(t: SizeTotal, currency: string): string {
  if (t.count === 0) return "—";
  return `${t.count} · ${moneyLabel(t.amount_cents + t.bonus_cents, currency)}`;
}

function WeekTable({ week }: { week: VoucherSalesWeek }) {
  return (
    <div className="mt-6" data-admin-voucher-week={week.week_start}>
      <p className="text-sm font-semibold">
        Week of {formatShortDate(week.week_start)} <span className="text-muted-foreground font-normal">· {week.currency}</span>
      </p>
      <div className="mt-2">
        <Table className="min-w-[640px]">
          <THead>
            <Tr>
              <Th sticky>Place</Th>
              {VOUCHER_SIZES.map((s) => (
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
              {VOUCHER_SIZES.map((s) => (
                <Td key={s} numeric className="font-semibold">
                  {cell(week.total[s], week.currency)}
                </Td>
              ))}
            </Tr>
            {week.places.map((p) => (
              <Tr key={p.place_id} data-voucher-week-place={p.place_id}>
                <Td sticky>{p.place_name}</Td>
                {VOUCHER_SIZES.map((s) => (
                  <Td key={s} numeric>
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

export function VoucherSalesCard({ weeks, windowWeeks }: { weeks: VoucherSalesWeek[]; windowWeeks: number }) {
  return (
    <SectionCard
      icon={<ChartBarIcon aria-hidden />}
      title="Voucher sales by week"
      subtitle={`Welcome, Small, Medium and Big, per place and in total, the last ${windowWeeks} weeks. Count · price + bonus.`}
      id="voucher-sales"
    >
      {weeks.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm" data-admin-voucher-sales-empty>
          No voucher sales in the window.
        </p>
      ) : (
        weeks.map((w) => <WeekTable key={`${w.week_start}-${w.currency}`} week={w} />)
      )}
    </SectionCard>
  );
}

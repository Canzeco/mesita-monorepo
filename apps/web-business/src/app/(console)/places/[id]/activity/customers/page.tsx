import { listCustomers } from "@/lib/api/monitor";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { CustomersList } from "@/components/place-manage/CustomersList";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { CustomersAnalyticsCard } from "@/components/place-manage/MonitorAnalytics";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.customers"); } };

// Customers (MESITA-4538, Pato: "it counts the people and how much you owe
// them"): guests with money rows here, what the place owes each, chips to
// their own lists. ?id=<customer key> shows one guest.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  await requireTab("customers");
  const sp = await searchParams;
  const customer = customerParam(sp.id);
  // MESITA-6754 (decision, reversible): the guests seen in the period; what
  // the place owes each stays as of now.
  const period = await pagePeriod(sp);
  const r = await listCustomers(id, customer, undefined, false, period);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "customers", { id: customer })} />;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        <ExportButton placeId={id} kind="customers" filter={{ id: customer, period }} name="customers" />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      {r.data.analytics ? <CustomersAnalyticsCard a={r.data.analytics} currency={r.data.currency} /> : null}
      <MonitorCard>
        <CustomersList key={`${customer ?? ""}|${period}`} placeId={id} initial={r.data} customer={customer} period={period} />
      </MonitorCard>
    </div>
  );
}

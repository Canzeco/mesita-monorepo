import { listCustomers } from "@/lib/business-api";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { CustomersList } from "@/components/place-manage/CustomersList";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { CustomersAnalyticsCard } from "@/components/place-manage/MonitorAnalytics";
import { LiveRefresh } from "@/lib/realtime/live-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers" };

// Customers (MESITA-4538, Pato: "it counts the people and how much you owe
// them"): guests with money rows here, what the place owes each, chips to
// their own lists. ?id=<customer key> shows one guest.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const customer = customerParam((await searchParams).id);
  const r = await listCustomers(id, customer);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "customers", { id: customer })} />;
  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        <ExportButton placeId={id} kind="customers" filter={{ id: customer }} name="customers" />
      </MonitorToolbar>
      {r.data.analytics ? <CustomersAnalyticsCard a={r.data.analytics} currency={r.data.currency} /> : null}
      <MonitorCard>
        <CustomersList key={customer ?? ""} placeId={id} initial={r.data} customer={customer} />
      </MonitorCard>
    </div>
  );
}

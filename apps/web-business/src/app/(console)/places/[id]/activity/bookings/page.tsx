import { listBookings } from "@/lib/api/bookings";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { BookingsList } from "./BookingsList";
import { word } from "@/i18n/word";
import { requireCapability } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("general.label.reservations"); } };

// Activity › Reservations (Pato, 2026-12-18, MESITA-7413): the tables guests
// booked here through Mesita. Read-only; the switch is on General.
export default async function BookingsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireCapability("reservations");
  const period = await pagePeriod(await searchParams);
  const r = await listBookings(id, period);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "bookings")} />;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind="bookings" filter={{ period }} name="reservations" />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      <BookingsList key={period} placeId={id} period={period} initial={r.data} />
    </div>
  );
}

import { ReservationsPage } from "@/components/consumer/activity/MeLists";

// /me/reservations/calendar — Bookings' Calendar tab (MESITA-5201, Pato:
// "for calendar don't create an extra page"). The same page, its Calendar
// chip picked; it was /me/integrations/calendar, a page of its own.
export const dynamic = "force-dynamic";

export default function Page() {
  return <ReservationsPage />;
}

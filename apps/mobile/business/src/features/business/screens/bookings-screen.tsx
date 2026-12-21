import { ACTIVITY_META, TAB_META, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { WebStub } from "../components/page-head";
import { PerformanceStrip } from "../components/performance-strip";

/** ACTIVITY › RESERVATIONS (the web's places/[id]/activity/bookings,
 *  MESITA-7413): the tables guests booked through Mesita. Its route and its
 *  place in Activity's select are here; its list comes with the Activity
 *  catch-up (MESITA-7586). */
export function BookingsScreen({ placeId }: { placeId: string }) {
  const t = useBusinessT(useBusinessIdentity().data?.flags.business_language === true);
  return <WebStub title={ACTIVITY_META.label} sub={t(`tabs.${TAB_META.bookings.line}`)} path={placeHref(placeId, "bookings")} top={<PerformanceStrip placeId={placeId} tab="bookings" />} />;
}

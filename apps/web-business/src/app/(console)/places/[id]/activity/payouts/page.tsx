import { PayoutsPage, type SearchParams } from "@/components/place-manage/MonitorPage";
import { pagePeriod } from "@/lib/monitor-period-server";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("payouts.label.payouts"); } };

// Payouts (MESITA-4679): money Stripe sent to the place's bank.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-6754: payouts created in the period; the balance stays now.
  return <PayoutsPage placeId={id} period={await pagePeriod(await searchParams)} />;
}

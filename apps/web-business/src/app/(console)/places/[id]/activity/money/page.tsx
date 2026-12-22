import { MonitorPage, type SearchParams } from "@/components/place-manage/MonitorPage";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.cardPayments"); } };

// Card payments (MESITA-4538; the URL stays /money, the Payments page owns
// /payments): Stripe card charges. Payouts is its own page (MESITA-4679).
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireTab("money");
  return <MonitorPage placeId={id} kind="payments" page="money" searchParams={searchParams} />;
}

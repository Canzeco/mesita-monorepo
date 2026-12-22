import { MonitorPage, type SearchParams } from "@/components/place-manage/MonitorPage";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.vouchers"); } };

// Vouchers (MESITA-4538; back on the rail by MESITA-4555): prepayments guests bought, each with its badge.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireTab("vouchers");
  return <MonitorPage placeId={id} kind="vouchers" page="vouchers" searchParams={searchParams} />;
}

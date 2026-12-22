import { MonitorPage, type SearchParams } from "@/components/place-manage/MonitorPage";
import { word } from "@/i18n/word";
import { requireCapability } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.gifts"); } };

// Gifts (MESITA-4555, Pato: "Gifts (this one is important)"): one row per gift link: who sent it, to whom, and its status.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireCapability("payments");
  return <MonitorPage placeId={id} kind="gifts" page="gifts" searchParams={searchParams} />;
}

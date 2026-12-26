import { redirect } from "next/navigation";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { placeTabHref } from "@/lib/routes";

export const dynamic = "force-dynamic";

// MESITA-8036: the card's stamps and rewards live on Activity › Visits. This address
// keeps working: it sends there with what it carried (?open=, ?period=).
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) query.append(k, one);
  const qs = query.toString();
  redirect(`${placeTabHref(id, "bills")}${qs ? `?${qs}` : ""}`);
}

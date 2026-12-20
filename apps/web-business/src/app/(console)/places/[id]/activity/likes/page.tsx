import { redirect } from "next/navigation";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { readPeriod } from "@/lib/monitor-period";
import { placeTabHref } from "@/lib/routes";

// Likes was its own page (MESITA-7262). It is the Likes list of Engagement
// now (MESITA-7474); an old link lands there, keeping its period.
export default async function LikesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const period = readPeriod(Array.isArray(sp.period) ? sp.period[0] : sp.period);
  redirect(`${placeTabHref(id, "views")}?list=likes${period ? `&period=${period}` : ""}`);
}

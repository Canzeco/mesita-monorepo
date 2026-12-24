import { notFound } from "next/navigation";
import { Advances } from "@/components/place-manage/Advances";
import { MonitorError } from "@/components/place-manage/MonitorFrame";
import { listAdvances } from "@/lib/api/monitor";
import { flagOn, requireTab } from "@/lib/identity";
import { placeTabHref } from "@/lib/routes";
import { word } from "@/i18n/word";
import { DEFAULT_PLACE_TZ } from "@mesita/place-profile/lib/place-time";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("advances.label.advances"); } };

// Activity › Funding (Pato, 2026-12-23, MESITA-7762): what Mesita paid the
// place ahead for credit it will sell. Behind `special_vouchers`: off, a 404.
// No period: credit out of an old one may still be selling.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTab("advances");
  if (!(await flagOn("special_vouchers"))) notFound();
  const r = await listAdvances(id);
  if (!r.ok) {
    if (r.code === "not_available") notFound();
    return <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(id, "advances")} />;
  }
  return <Advances rows={r.data.advances} timezone={r.data.timezone ?? DEFAULT_PLACE_TZ} />;
}

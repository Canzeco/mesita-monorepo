import { getPremier } from "@/lib/business-api";
import { PremierPanel } from "./PremierPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Premier" };

// Premier (MESITA-3103), read-only since MESITA-5423: the level guests see,
// the ad counts and the Upgrade days, running and queued (PremierPanel). A
// place never buys a plan; guests upgrade it from the Mesita app.
export default async function PremierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getPremier(id);
  return (
    <div className="pb-8">
      <PremierPanel data={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </div>
  );
}

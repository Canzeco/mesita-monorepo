import { getPremier } from "@/lib/api/premier";
import { PremierPanel } from "./PremierPanel";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("premier.label.premier"); } };

// Premier (MESITA-3103): the level guests see, the ad counts and the Upgrade
// days, running and queued (PremierPanel). With genesis_premier_plans on
// (MESITA-5749) the owner also buys, upgrades or renews the plan here;
// `?refill=` is Stripe Checkout's return, and the read answers that purchase.
export default async function PremierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ refill?: string | string[]; flow?: string | string[] }>;
}) {
  const { id } = await params;
  const { refill, flow } = await searchParams;
  // MESITA-7700: with the capability off this address is a 404, like any
  // unknown one, but for a payment coming back from Stripe (MESITA-7724).
  if (!refill) await requireTab("premier");
  // MESITA-6467: the upgrade flow a verified claim continued here with.
  const flowId = typeof flow === "string" && /^[0-9a-f-]{36}$/i.test(flow) ? flow : null;
  const sessionId = typeof refill === "string" && refill ? refill : null;
  const res = await getPremier(id, sessionId);
  return (
    <PremierPanel
        placeId={id}
        sessionId={sessionId}
        flowId={flowId}
        data={res.ok ? res.data : null}
        loadError={res.ok ? null : res.error}
    />
  );
}

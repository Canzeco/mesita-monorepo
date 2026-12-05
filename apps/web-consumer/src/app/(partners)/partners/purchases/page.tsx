import { PartnersPurchases } from "../PartnersPurchases";
import { requirePartnerSession } from "../partner-session";

// partners.mesita.ai/purchases (MESITA-5788): the console's Purchases entry.
export const dynamic = "force-dynamic";

export default async function PartnersPurchasesPage() {
  await requirePartnerSession();
  return <PartnersPurchases />;
}

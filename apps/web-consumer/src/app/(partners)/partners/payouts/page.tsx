import { PartnersPayouts } from "../PartnersPayouts";
import { requirePartnerSession } from "../partner-session";

// partners.mesita.ai/payouts (MESITA-5788): the console's Payouts entry.
export const dynamic = "force-dynamic";

export default async function PartnersPayoutsPage() {
  await requirePartnerSession();
  return <PartnersPayouts />;
}

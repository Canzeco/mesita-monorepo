import { PartnersCode } from "../PartnersConsole";
import { requirePartnerSession } from "../partner-session";

// partners.mesita.ai/code (MESITA-5788): the console's Code entry.
export const dynamic = "force-dynamic";

export default async function PartnersCodePage() {
  await requirePartnerSession();
  return <PartnersCode />;
}

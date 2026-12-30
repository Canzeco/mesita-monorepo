import { GoogleLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.google"); } };

// Google (MESITA-8162; docs/business-app/google.md): Coming soon for every
// place, whatever its account. A page of its own in the menu; it keeps the
// address it had inside Payments, so it stands beside Payments' [view] and
// asks for no capability.
export default async function GooglePage() {
  await requireTab("google");
  const t = await getServerT();
  return <ComingSoon icon={GoogleLogoIcon} title={t("tabs.soonTitle")} body={t("tabs.googleSoon")} />;
}

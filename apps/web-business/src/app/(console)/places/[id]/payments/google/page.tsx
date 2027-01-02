import { GoogleLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.google"); } };

// Google (MESITA-8162; docs/business-app/google.md): Coming soon for every
// place, whatever its account. A page of Partner (MESITA-8255), with no
// padlock: it reads nothing of the account, so it stands beside Payments' [view].
export default async function GooglePage() {
  const t = await getServerT();
  return <ComingSoon icon={GoogleLogoIcon} title={t("tabs.soonTitle")} body={t("tabs.googleSoon")} />;
}

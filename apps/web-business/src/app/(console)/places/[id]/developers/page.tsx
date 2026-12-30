import { CodeIcon } from "@phosphor-icons/react/dist/ssr";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.developers"); } };

// Developers (MESITA-8162): Mesita's MCP and API, coming soon. No key, no button.
export default async function DevelopersPage() {
  await requireTab("developers");
  const t = await getServerT();
  return <ComingSoon icon={CodeIcon} title={t("tabs.soonTitle")} body={t("tabs.developersSoon")} />;
}

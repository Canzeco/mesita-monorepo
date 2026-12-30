import { CreditCardIcon } from "@phosphor-icons/react/dist/ssr";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.card"); } };

// Partner › Card (MESITA-7758, MESITA-8162): the place's own Mesita card. Nothing is built, so the
// page says it is not available yet and offers nothing: no sign-up, no
// numbers, no drawing of a card. With the capability off it is a 404.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTab("card", id);
  const t = await getServerT();
  return <ComingSoon icon={CreditCardIcon} title={t("tabs.cardSoonTitle")} body={t("tabs.cardSoonBody")} />;
}
